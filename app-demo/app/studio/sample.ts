export const sample={
  title:"Axial impeller",space:"local",autoRotate:false,
  parts:[
    {id:"hub",label:"Rotor hub",type:"cylinder",size:[.72,.76,.82],rot:[90,0,0],entity:"rotor",color:"#354759",material:"metal"},
    {id:"cap",label:"Centre cap",parent:"hub",type:"cylinder",size:[.55,.68,.2],pos:[0,.5,0],color:"#e67a47",material:"metal"},
    {id:"shaft",label:"Drive shaft",parent:"hub",type:"cylinder",size:[.23,.23,1.73],pos:[0,-.2,0],material:"steel"},
    {id:"shaft-tip",label:"Shaft end",parent:"hub",type:"cylinder",size:[.15,.15,.06],pos:[0,.67,0],color:"#23303a"},
    {id:"blade",label:"Impeller blade",parent:"hub",type:"polymesh",entity:"rotor/vanes",
      generator:{kind:"sweep",profile:[[-.18,0],[-.14,-.064],[.04,-.07],[.22,.015],[.16,.062],[-.02,.084],[-.16,.045]],
        path:[[0,0,.66],[.035,0,1.03],[.115,.01,1.44],[.245,.024,1.82],[.41,.06,2.2],[.69,.08,2.58]],
        twist:49,endScale:2.45},rot:[0,0,0],color:"#75c5c6",material:"metal"},
    {id:"rim",label:"Outer rim",type:"pipe",size:[3.02,2.85,.74],color:"#485d75",rot:[90,0,0],entity:"case",material:"metal"},
    {id:"lip",label:"Polished lip",type:"torus",size:[2.93,.078],pos:[0,0,.37],entity:"case",material:"aluminium"},
    {id:"trim",label:"Copper trim",type:"torus",size:[3.016,.041],pos:[0,0,.18],entity:"case",color:"#ef9462",material:"metal"},
  ],
  ops:[{op:"radial",of:"blade",count:12,axis:"y",center:[0,0,0]}],
};
