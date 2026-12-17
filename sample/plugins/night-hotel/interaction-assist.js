// An explicit exit may restore posture. Manual input, cancellation and timeouts never do.
export function assistProgress({manual,valid,expired,distance,tolerance,exit,clear}){
 if(manual||!valid||expired)return 'cancel';
 if(distance>=tolerance)return 'move';
 return exit&&clear?'stand':'finish';
}
export function chaseCrouchHint(t,{touch,key}){
 return t(touch?'hotel.chaseCrouchTouch':'hotel.chaseCrouchKey',{key});
}
