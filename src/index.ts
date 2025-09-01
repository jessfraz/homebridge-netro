import { API } from 'homebridge';
import { NetroPlatform } from './platform';
export = (api: API) => { api.registerPlatform('homebridge-netro','Netro', NetroPlatform); };
