// homebridge-netro entry, v1.1.4
module.exports = (api) => {
  // Important: use full package name for namespace + alias 'Netro'
  api.registerPlatform('homebridge-netro', 'Netro', require('./platform').NetroPlatform);
};
