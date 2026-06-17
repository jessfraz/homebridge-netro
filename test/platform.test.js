/* eslint-env node */
'use strict';

const assert = require('assert');
const { NetroPlatform } = require('../platform');

class FakeCharacteristic {
  constructor(name) {
    this.name = name;
    this.value = undefined;
  }

  onSet(handler) {
    this.onSetHandler = handler;
    return this;
  }
}

class FakeService {
  constructor(type, displayName, subtype) {
    this.type = type;
    this.displayName = displayName;
    this.subtype = subtype;
    this.characteristics = new Map();
  }

  setCharacteristic(characteristic, value) {
    this.getCharacteristic(characteristic).value = value;
    return this;
  }

  updateCharacteristic(characteristic, value) {
    this.getCharacteristic(characteristic).value = value;
    return this;
  }

  getCharacteristic(characteristic) {
    const key = String(characteristic);
    if (!this.characteristics.has(key)) this.characteristics.set(key, new FakeCharacteristic(key));
    return this.characteristics.get(key);
  }
}

class FakeAccessory {
  constructor(name, uuid, category, serviceTypes) {
    this.displayName = name;
    this.UUID = uuid;
    this.category = category;
    this.context = {};
    this.services = [new FakeService(serviceTypes.AccessoryInformation)];
  }

  addService(type, displayName, subtype) {
    const service = new FakeService(type, displayName, subtype);
    this.services.push(service);
    return service;
  }

  getService(type) {
    return this.services.find(service => service.type === type);
  }
}

function fakeHomebridgeApi() {
  const Service = {
    AccessoryInformation: 'AccessoryInformation',
    Battery: 'Battery',
    HumiditySensor: 'HumiditySensor',
    LightSensor: 'LightSensor',
    Lightbulb: 'Lightbulb',
    TemperatureSensor: 'TemperatureSensor',
    Valve: 'Valve',
  };
  const Characteristic = {
    Active: 'Active',
    BatteryLevel: 'BatteryLevel',
    Brightness: 'Brightness',
    ChargingState: Object.assign('ChargingState', { NOT_CHARGEABLE: 2 }),
    ColorTemperature: 'ColorTemperature',
    CurrentAmbientLightLevel: 'CurrentAmbientLightLevel',
    CurrentRelativeHumidity: 'CurrentRelativeHumidity',
    CurrentTemperature: 'CurrentTemperature',
    FirmwareRevision: 'FirmwareRevision',
    Hue: 'Hue',
    InUse: 'InUse',
    Manufacturer: 'Manufacturer',
    Model: 'Model',
    Name: 'Name',
    RemainingDuration: 'RemainingDuration',
    Saturation: 'Saturation',
    SerialNumber: 'SerialNumber',
    SetDuration: 'SetDuration',
    StatusLowBattery: Object.assign('StatusLowBattery', { BATTERY_LEVEL_LOW: 1, BATTERY_LEVEL_NORMAL: 0 }),
    ValveType: 'ValveType',
  };

  return {
    registered: [],
    unregistered: [],
    hap: {
      Categories: {
        LIGHTBULB: 5,
        SENSOR: 10,
        SPRINKLER: 28,
      },
      Characteristic,
      Service,
      uuid: {
        generate: value => `uuid:${value}`,
      },
    },
    on() {},
    platformAccessory: class extends FakeAccessory {
      constructor(name, uuid, category) {
        super(name, uuid, category, Service);
      }
    },
    registerPlatformAccessories(plugin, platform, accessories) {
      this.registered.push({ plugin, platform, accessories });
    },
    unregisterPlatformAccessories(plugin, platform, accessories) {
      this.unregistered.push({ plugin, platform, accessories });
    },
  };
}

function fakeLogger() {
  const entries = [];
  const logger = {};
  for (const level of ['info', 'warn', 'error']) {
    logger[level] = (...args) => entries.push({ level, args });
  }
  logger.entries = entries;
  return logger;
}

async function withDisabledFallbackTimer(run) {
  const realSetTimeout = global.setTimeout;
  global.setTimeout = () => undefined;
  try {
    await run();
  } finally {
    global.setTimeout = realSetTimeout;
  }
}

class TestNetroPlatform extends NetroPlatform {
  constructor(log, config, api, responses) {
    super(log, config, api);
    this.responses = responses;
    this.requests = [];
  }

  _netroGet(path) {
    this.requests.push(path);
    if (path.startsWith('/npa/v1/info.json')) return Promise.resolve(this.responses.info);
    if (path.startsWith('/npa/v1/sensor_data.json')) return Promise.resolve(this.responses.sensorData);
    throw new Error(`unexpected path: ${path}`);
  }
}

async function testDiscoversWhispererFromSensorInfo() {
  await withDisabledFallbackTimer(async () => {
    const api = fakeHomebridgeApi();
    const log = fakeLogger();
    const platform = new TestNetroPlatform(log, {
      devices: [{ serial: 'ec64c9171040' }],
      pollInterval: 60,
    }, api, {
      info: {
        status: 'OK',
        data: {
          sensor: {
            name: 'Valencia Orange',
            serial: 'ec64c9171040',
            status: 'ONLINE',
            version: '3.1',
            sw_version: '3.1.5',
            battery_level: 0.84,
          },
        },
      },
      sensorData: {
        status: 'OK',
        data: {
          sensor_data: [
            { id: 1, time: '2026-06-17T15:00:00', moisture: 30, sunlight: 0.1, celsius: 19 },
            { id: 2, time: '2026-06-17T16:00:00', moisture: 42, sunlight: 0.123, celsius: 21.5, battery_level: 0.83 },
          ],
        },
      },
    });

    await platform.discoverDevices();

    assert.strictEqual(api.registered.length, 1);
    assert.strictEqual(platform.accessories.length, 1);
    const accessory = platform.accessories[0];
    assert.strictEqual(accessory.displayName, 'Valencia Orange');
    assert.strictEqual(accessory.context.kind, 'sensor');
    assert.deepStrictEqual(platform.requests, [
      '/npa/v1/info.json?key=ec64c9171040',
      '/npa/v1/sensor_data.json?key=ec64c9171040',
    ]);

    const humidity = accessory.getService(api.hap.Service.HumiditySensor);
    const temperature = accessory.getService(api.hap.Service.TemperatureSensor);
    const light = accessory.getService(api.hap.Service.LightSensor);
    const battery = accessory.getService(api.hap.Service.Battery);

    assert.strictEqual(humidity.getCharacteristic(api.hap.Characteristic.CurrentRelativeHumidity).value, 42);
    assert.strictEqual(temperature.getCharacteristic(api.hap.Characteristic.CurrentTemperature).value, 21.5);
    assert.strictEqual(light.getCharacteristic(api.hap.Characteristic.CurrentAmbientLightLevel).value, 123);
    assert.strictEqual(battery.getCharacteristic(api.hap.Characteristic.BatteryLevel).value, 83);
    assert.strictEqual(battery.getCharacteristic(api.hap.Characteristic.StatusLowBattery).value, 0);
    assert.strictEqual(log.entries.some(entry => entry.args[0] === '[API] invalid info for %s: %j'), false);
  });
}

async function testStillDiscoversControllerFromDeviceInfo() {
  await withDisabledFallbackTimer(async () => {
    const api = fakeHomebridgeApi();
    const log = fakeLogger();
    const platform = new TestNetroPlatform(log, {
      devices: [{ serial: 'controller-key' }],
    }, api, {
      info: {
        status: 'OK',
        data: {
          device: {
            name: 'Front Yard',
            serial: 'controller-key',
            zones: [
              { ith: 1, name: 'Citrus' },
            ],
          },
        },
      },
    });

    await platform.discoverDevices();

    assert.strictEqual(api.registered.length, 1);
    const accessory = platform.accessories[0];
    assert.strictEqual(accessory.displayName, 'Citrus');
    assert.strictEqual(accessory.context.kind, 'controller');
    assert.strictEqual(accessory.getService(api.hap.Service.Valve).getCharacteristic(api.hap.Characteristic.Name).value, 'Citrus');
  });
}

(async () => {
  await testDiscoversWhispererFromSensorInfo();
  await testStillDiscoversControllerFromDeviceInfo();
  console.log('platform tests passed');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
