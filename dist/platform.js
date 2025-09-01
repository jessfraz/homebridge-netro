'use strict';
const https_1 = require('https');
class NetroPlatform {
  constructor(log, config, api) {
    this.log=log; this.config=config; this.api=api;
    this.Service=this.api.hap.Service; this.Characteristic=this.api.hap.Characteristic;
    this.accessories=[]; this.deviceAccessories={}; this.activeTimers={};
    this.defaultDurationSec=300; this.pollIntervalSeconds=60; this.locale='en'; this.autoPrune=true; this.typeCounters={};
    if (!config || !Array.isArray(config.devices) || config.devices.length===0) { this.log.warn('No Netro devices configured. Plugin will not start.'); return; }
    const cfgLoc=(config.locale||'auto'); if (cfgLoc==='fr') this.locale='fr'; else if (cfgLoc==='auto') { const env=(process.env.LANG||'').toLowerCase(); if (env.startsWith('fr')) this.locale='fr'; }
    this.defaultDurationSec=Math.max(60, Math.round((config.defaultDurationMinutes ?? 5)*60));
    this.pollIntervalSeconds=Math.max(30, Math.round(config.pollInterval ?? 60));
    this.autoPrune=config.autoPruneAccessories !== false;
    for (const dev of config.devices) { const serial=String(dev.serial); this.deviceAccessories[serial]=[]; }
    api.on('didFinishLaunching', ()=>{
      this.log.info(`Initializing Netro platform with ${config.devices.length} device(s)...`);
      this.discoverDevices().catch(err=>this.log.error('Discover error:', err?.message||err));
      if (this.pollIntervalSeconds>0) this.pollInterval=setInterval(()=>this.pollStatus(), this.pollIntervalSeconds*1000);
    });
    api.on('shutdown', ()=>{
      this.log.debug('Netro platform shutting down, clearing timers...');
      if (this.pollInterval) clearInterval(this.pollInterval);
      Object.values(this.activeTimers).forEach(t=>clearTimeout(t));
    });
  }
  configureAccessory(accessory){ this.log.debug('Restoring cached accessory:', accessory.displayName); this.accessories.push(accessory); }
  deviceLabel(type, index){ const names={controller:'Netro Spark', sensor:'Netro Whisperer', lamp:'Netro Lapland S1'}; const label=names[type]||'Netro Device'; return `${label} ${index}`; }
  nextIndexForType(type){ this.typeCounters[type]=(this.typeCounters[type]??0)+1; return this.typeCounters[type]; }
  async discoverDevices(){
    const desiredAllUUIDs = new Set();
    for (const device of (this.config.devices||[])) {
      const serial=String(device.serial); const deviceCfg=device;
      const includeSet=Array.isArray(deviceCfg.includeZones)?new Set(deviceCfg.includeZones.map(n=>parseInt(String(n),10))):null;
      const info = await this.netroGet(`/npa/v1/info.json?key=${encodeURIComponent(serial)}`).catch(e=>{ this.log.error(`Failed to fetch info for ${serial}: ${e?.message||e}`); return undefined; });
      if (!info||info.status!=='OK'||!info.data||!info.data.device) continue;
      const controllerZones = info.data.device?.zones || [];
      const type = deviceCfg.type && deviceCfg.type!=='auto' ? deviceCfg.type : (controllerZones.length>0 ? 'controller' : 'sensor');
      const index=this.nextIndexForType(type);
      const baseName=this.deviceLabel(type==='auto'?'controller':type, index);
      const deviceSpecificDefault=Math.max(60, Math.round((deviceCfg.defaultDurationMinutes ?? (this.config.defaultDurationMinutes ?? 5))*60));
      if (type==='controller'){
        const desiredUUIDs=new Set();
        for (const zone of controllerZones){
          const zoneIndex = zone.ith ?? zone.index ?? zone.id ?? 0;
          if (includeSet && !includeSet.has(parseInt(String(zoneIndex),10))) continue;
          const zoneName = zone.name || `Zone ${zoneIndex}`;
          const accName = `${baseName} – ${zoneName}`;
          const uuid=this.api.hap.uuid.generate(`netro-${serial}-zone-${zoneIndex}`);
          desiredUUIDs.add(uuid); desiredAllUUIDs.add(uuid);
          let accessory=this.accessories.find(a=>a.UUID===uuid);
          if (!accessory){ accessory=new this.api.platformAccessory(accName, uuid, this.api.hap.Categories.SPRINKLER); this.api.registerPlatformAccessories('homebridge-netro','Netro',[accessory]); this.accessories.push(accessory); }
          accessory.displayName=accName; accessory.context.deviceSerial=serial; accessory.context.zoneIndex=zoneIndex; accessory.context.includeSignature=JSON.stringify(Array.from(includeSet ?? [])); accessory.context.type='controller'; accessory.context.baseName=baseName;
          let service=accessory.getService(this.Service.Valve); if (!service) service=accessory.addService(this.Service.Valve);
          service.setCharacteristic(this.Characteristic.Name, accName); service.setCharacteristic(this.Characteristic.ValveType, 1);
          service.setCharacteristic(this.Characteristic.SetDuration, deviceSpecificDefault); service.setCharacteristic(this.Characteristic.RemainingDuration, 0);
          service.setCharacteristic(this.Characteristic.InUse, 0); service.setCharacteristic(this.Characteristic.Active, 0);
          // When Active changes, start/stop watering
          service.getCharacteristic(this.Characteristic.Active).onSet(async (value)=>this.handleActiveSet(accessory, value));
          // Safety: when SetDuration is changed while active, restart countdown
          service.getCharacteristic(this.Characteristic.SetDuration).onSet(async (sec)=>{
            const active = service.getCharacteristic(this.Characteristic.Active).value;
            if (active === 1) {
              this._armEndTimer(serial, zoneIndex, service, Math.max(1, Math.ceil((sec||this.defaultDurationSec)/60)));
            }
          });
          if (!this.deviceAccessories[serial]) this.deviceAccessories[serial]=[];
          if (!this.deviceAccessories[serial].includes(accessory)) this.deviceAccessories[serial].push(accessory);
        }
        if (this.autoPrune){
          const current=[...(this.deviceAccessories[serial]||[])];
          const toRemove=current.filter(a=>!desiredUUIDs.has(a.UUID));
          if (toRemove.length){ this.log.info(`Auto-prune: unregistering ${toRemove.length} hidden zone(s) for ${baseName}.`);
            this.api.unregisterPlatformAccessories('homebridge-netro','Netro',toRemove);
            this.deviceAccessories[serial]=(this.deviceAccessories[serial]||[]).filter(a=>!toRemove.includes(a));
            toRemove.forEach(a=>{ const i=this.accessories.findIndex(x=>x.UUID===a.UUID); if (i>=0) this.accessories.splice(i,1); });
          }
        }
      } else if (type==='sensor'){
        const uuid=this.api.hap.uuid.generate(`netro-${serial}-sensor`);
        desiredAllUUIDs.add(uuid);
        let accessory=this.accessories.find(a=>a.UUID===uuid);
        if (!accessory){ accessory=new this.api.platformAccessory(baseName, uuid, this.api.hap.Categories.SENSOR); this.api.registerPlatformAccessories('homebridge-netro','Netro',[accessory]); this.accessories.push(accessory); }
        accessory.displayName=baseName; accessory.context.deviceSerial=serial; accessory.context.type='sensor';
        let hum=accessory.getService(this.Service.HumiditySensor)||accessory.addService(this.Service.HumiditySensor);
        hum.setCharacteristic(this.Characteristic.Name, this.locale==='fr'?'Humidité du sol':'Soil Humidity');
        let temp=accessory.getService(this.Service.TemperatureSensor)||accessory.addService(this.Service.TemperatureSensor);
        temp.setCharacteristic(this.Characteristic.Name, this.locale==='fr'?'Température':'Temperature');
        let light=accessory.getService(this.Service.LightSensor)||accessory.addService(this.Service.LightSensor);
        light.setCharacteristic(this.Characteristic.Name, this.locale==='fr'?'Lumière':'Light');
        hum.updateCharacteristic(this.Characteristic.CurrentRelativeHumidity, 0);
        temp.updateCharacteristic(this.Characteristic.CurrentTemperature, 0);
        light.updateCharacteristic(this.Characteristic.CurrentAmbientLightLevel, 0.0001);
      } else if (type==='lamp'){
        const uuid=this.api.hap.uuid.generate(`netro-${serial}-lamp`);
        desiredAllUUIDs.add(uuid);
        let accessory=this.accessories.find(a=>a.UUID===uuid);
        if (!accessory){ accessory=new this.api.platformAccessory(baseName, uuid, this.api.hap.Categories.LIGHTBULB); this.api.registerPlatformAccessories('homebridge-netro','Netro',[accessory]); this.accessories.push(accessory); }
        accessory.displayName=baseName; accessory.context.deviceSerial=serial; accessory.context.type='lamp';
        let light=accessory.getService(this.Service.Lightbulb)||accessory.addService(this.Service.Lightbulb);
        light.setCharacteristic(this.Characteristic.Name, baseName);
        if (!light.testCharacteristic(this.Characteristic.Brightness)) light.addCharacteristic(this.Characteristic.Brightness);
        if (!light.testCharacteristic(this.Characteristic.Hue)) light.addCharacteristic(this.Characteristic.Hue);
        if (!light.testCharacteristic(this.Characteristic.Saturation)) light.addCharacteristic(this.Characteristic.Saturation);
        if (!light.testCharacteristic(this.Characteristic.ColorTemperature)) light.addCharacteristic(this.Characteristic.ColorTemperature);
        light.getCharacteristic(this.Characteristic.On).onSet(async (value)=>{ this.log.info(`Lamp ${baseName} set On=${value}`); });
      }
    }
    if (this.autoPrune){
      const toRemove=this.accessories.filter(a=>!desiredAllUUIDs.has(a.UUID));
      if (toRemove.length){ this.log.info(`Auto-prune: unregistering ${toRemove.length} stale accessory(ies).`);
        this.api.unregisterPlatformAccessories('homebridge-netro','Netro',toRemove);
        toRemove.forEach(a=>{ const i=this.accessories.findIndex(x=>x.UUID===a.UUID); if (i>=0) this.accessories.splice(i,1); });
      }
    }
  }
  async handleActiveSet(accessory, value){
    const serial=accessory.context.deviceSerial; const zoneIndex=accessory.context.zoneIndex;
    const service=accessory.getService(this.Service.Valve);
    if (value===1){
      const durationSec=service.getCharacteristic(this.Characteristic.SetDuration).value || this.defaultDurationSec;
      let durationMin=Math.max(1, Math.ceil(durationSec/60));
      const postData={ key: serial, zones: [Number(zoneIndex)], duration: durationMin };
      try{
        const res=await this.netroPost('/npa/v1/water.json', postData);
        if (!res||res.status!=='OK') throw new Error('API status not OK');
        service.updateCharacteristic(this.Characteristic.InUse, 1);
        service.updateCharacteristic(this.Characteristic.RemainingDuration, durationMin*60);
        this._armEndTimer(serial, zoneIndex, service, durationMin);
      } catch(e){
        this.log.error(`Failed start watering zone ${zoneIndex} on ${serial}: ${e?.message||e}`);
        service.updateCharacteristic(this.Characteristic.Active, 0);
        service.updateCharacteristic(this.Characteristic.InUse, 0);
        service.updateCharacteristic(this.Characteristic.RemainingDuration, 0);
      }
    } else {
      await this._stopNow(serial, zoneIndex, service);
    }
  }
  _armEndTimer(serial, zoneIndex, service, durationMin){
    const tKey=`${serial}:${zoneIndex}`;
    if (this.activeTimers[tKey]) clearTimeout(this.activeTimers[tKey]);
    this.activeTimers[tKey]=setTimeout(async ()=>{
      await this._stopNow(serial, zoneIndex, service);
    }, durationMin*60*1000 + 3000); // +3s cushion
  }
  async _stopNow(serial, zoneIndex, service){
    try { await this.netroPost('/npa/v1/stop_water.json', { key: serial }); } catch(e){ this.log.warn(`Stop command may have failed for ${serial}: ${e}`); }
    const tKey=`${serial}:${zoneIndex}`;
    if (this.activeTimers[tKey]) { clearTimeout(this.activeTimers[tKey]); delete this.activeTimers[tKey]; }
    service.updateCharacteristic(this.Characteristic.Active, 0);
    service.updateCharacteristic(this.Characteristic.InUse, 0);
    service.updateCharacteristic(this.Characteristic.RemainingDuration, 0);
  }
  pollStatus(){
    for (const device of (this.config.devices||[])) {
      const serial=String(device.serial);
      this.netroGet(`/npa/v1/info.json?key=${encodeURIComponent(serial)}`).then(data=>{
        if (!data||data.status!=='OK'||!data.data) return;
        const deviceInfo=data.data.device; if (!deviceInfo) return;
        if (deviceInfo.status==='WATERING'){
          const today=new Date(); const dateStr=today.toISOString().slice(0,10);
          this.netroGet(`/npa/v1/schedules.json?key=${encodeURIComponent(serial)}&start_date=${dateStr}&end_date=${dateStr}`).then(data2=>{
            if (!data2||data2.status!=='OK'||!data2.data) return;
            const schedules=data2.data.schedules||[];
            schedules.forEach((schedule)=>{
              if (schedule.status==='EXECUTING'){
                const zoneIndex=schedule.zone;
                const acc=(this.deviceAccessories[serial]||[]).find(a=>a.context.zoneIndex===zoneIndex);
                if (!acc) return;
                const serv=acc.getService(this.Service.Valve); if (!serv) return;
                const wasActive=serv.getCharacteristic(this.Characteristic.Active).value;
                let remainingSec=0;
                if (schedule.end_time){ const endTime=new Date(schedule.end_time); const now=new Date(); remainingSec=Math.max(0, Math.round((endTime.getTime()-now.getTime())/1000)); }
                if (!wasActive){ serv.updateCharacteristic(this.Characteristic.Active, 1); serv.updateCharacteristic(this.Characteristic.InUse, 1); }
                serv.updateCharacteristic(this.Characteristic.RemainingDuration, remainingSec);
              }
            });
          }).catch(()=>{});
        } else {
          // Not watering: ensure every zone is reset (covers timeouts missed due to restart)
          const accessories=this.deviceAccessories[serial]||[];
          accessories.forEach(acc=>{
            const serv=acc.getService(this.Service.Valve); if (!serv) return;
            serv.updateCharacteristic(this.Characteristic.Active, 0);
            serv.updateCharacteristic(this.Characteristic.InUse, 0);
            serv.updateCharacteristic(this.Characteristic.RemainingDuration, 0);
            const timerKey=`${serial}:${acc.context.zoneIndex}`;
            if (this.activeTimers[timerKey]) { clearTimeout(this.activeTimers[timerKey]); delete this.activeTimers[timerKey]; }
          });
        }
      }).catch(()=>{});
    }
  }
  netroGet(path){
    return new Promise((resolve,reject)=>{
      const req=(0, https_1.request)({method:'GET',hostname:'api.netrohome.com',path}, res=>{
        let data=''; res.on('data',c=>data+=c); res.on('end',()=>{ try{ resolve(JSON.parse(data)); } catch{ reject(new Error('Invalid JSON')); } });
      }); req.on('error', reject); req.end();
    });
  }
  netroPost(path, payload){
    return new Promise((resolve,reject)=>{
      const body=JSON.stringify(payload);
      const req=(0, https_1.request)({method:'POST',hostname:'api.netrohome.com',path,headers:{'Content-Type':'application/json','Content-Length': Buffer.byteLength(body)}}, res=>{
        let data=''; res.on('data',c=>data+=c); res.on('end',()=>{ try{ resolve(JSON.parse(data)); } catch{ reject(new Error('Invalid JSON')); } });
      }); req.on('error', reject); req.write(body); req.end();
    });
  }
}
module.exports = { NetroPlatform };
