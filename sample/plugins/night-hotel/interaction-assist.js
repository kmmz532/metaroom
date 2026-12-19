// Compatibility entry point; the localized chase hint belongs to Night Hotel.
export * from './api/interaction-assist.js';

export function chaseCrouchHint(t,{touch,key}){
 return t(touch?'hotel.chaseCrouchTouch':'hotel.chaseCrouchKey',{key});
}
