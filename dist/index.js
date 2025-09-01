'use strict';
const platform_1 = require('./platform');
module.exports = (api) => { api.registerPlatform('homebridge-netro','Netro', platform_1.NetroPlatform); };
