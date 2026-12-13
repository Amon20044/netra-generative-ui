# Operator recipes

```json
{"op":"radial","of":"blade","count":4,"axis":"y","center":[0,0.3,0]}   // propeller, fan, landing legs, grid fins
{"op":"radial","of":"fin","count":4,"axis":"y","start":45}               // offset the whole set by 45 degrees
{"op":"ring","of":"engine","count":8,"radius":0.3,"axis":"y"}            // engine cluster, bolt circle, seats
{"op":"array","of":"car","count":3,"offset":[3.1,0,0]}                   // carriages, sleepers, stairs, fence posts
{"op":"array","of":"step","count":8,"offset":[0.3,0.2,0],"rot":[0,10,0]} // spiral stair
{"op":"mirror","of":"wheel","axis":"z"}                                  // left/right pairs
{"op":"grid","of":"tile","counts":[4,3],"spacing":[1.2,1.2]}
{"op":"set","of":"blades","color":"#ff7a3d","label":"Blades"}
{"op":"delete","of":"scaffold"}
```

- An id selects that part **and its copies**; a group id selects the whole group.
- Spin about the hub, not the blade: `anim:{type:"spin",axis:"y",speed:7,pivot:[0,0.3,0]}`. Copies keep the pivot in step.
- Ops run in order: `array` then `mirror` mirrors the array too.
- Mirroring uses a negative scale (both sides are drawn); for noise-displaced organic parts prefer `radial count:2`.

## Worked example: propeller (≈ 30 tokens of ops)
```json
{"title":"Propeller","parts":[
 {"id":"hub","group":"hub","label":"Hub","type":"sphere","size":[0.38],"material":"chrome"},
 {"id":"blade","group":"blades","label":"Blades","type":"box","size":[1.7,0.05,0.36],"pos":[1.15,0,0],"rot":[16,0,0],"color":"#ff7a3d","anim":{"type":"spin","axis":"y","speed":7,"pivot":[0,0,0]}}],
 "ops":[{"op":"radial","of":"blade","count":3,"axis":"y"}]}
```
