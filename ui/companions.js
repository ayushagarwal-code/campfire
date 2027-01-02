// Native-pixel visitors. Their feet are the anchor for both the campsite and shop.
const ink = '#301831', cream = '#ffedc3', gleam = '#fffbe0', rim = '#ffbe6f'
const pink = '#f18472', shadow = '#ae6261', coat = '#eb5927'

function brushes(ctx) {
  function rect(color, x, y, w = 1, h = 1) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }

  function oval(color, x, y, w, h) {
    for (let j = -h; j <= h; j++) {
      const r = Math.round(w * Math.sqrt(1 - (j / (h + .18)) ** 2))
      rect(color, x - r, y + j, r * 2 + 1, 1)
    }
  }

  // Fill a hand-drawn contour one scanline at a time to avoid antialiased edges.
  function shape(color, ...points) {
    const ys = points.filter((_, i) => i % 2)
    const bottom = Math.max(...ys)
    for (let y = Math.min(...ys); y < bottom; y++) {
      const edges = []
      for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
        const a = points[i+1], b = points[j+1]
        if ((a > y) !== (b > y)) {
          edges.push(Math.round(points[i] + (points[j]-points[i]) * (y+.5-a) / (b-a)))
        }
      }
      edges.sort((a,b) => a-b)
      for (let i = 0; i < edges.length; i += 2) rect(color, edges[i], y, edges[i+1]-edges[i])
    }
  }

  function eye(x,y,closed,large=false) {
    if (closed) {
      rect(ink,x-2,y-1,5,2)
      rect(ink,x-3,y,1,2)
      rect(ink,x+3,y,1,2)
      return
    }
    if (large) {
      oval('#76333f',x,y,5,6)
      oval('#ffab42',x,y,4,5)
      rect('#ffe97c',x-2,y+4,5)
    }
    oval('#291328',x,y,large ? 3 : 2,large ? 4 : 3)
    rect('#884252',x-1,y+2,3)
    rect(gleam,x,y-2,2,2)
    rect('#ffcb7b',x-1,y+1)
  }

  return { ctx, rect, oval, shape, eye }
}

function fox({ctx,rect,oval,shape,eye}, {sway,breath,closed}) {
  // Brush tail with a pale tip curling up behind the haunch.
  const tip = -24 + sway
  shape(ink,-6,0,-20,-1,-27,-6,-30,-12,-30,tip,-24,-19,-15,-17,-4,-8)
  shape('#9c3040',-7,-1,-19,-2,-26,-7,-29,-12,-29,tip+3,-22,-17,-14,-15,-5,-7)
  shape(coat,-6,-2,-21,-5,-26,-10,-27,tip+5,-22,-17,-14,-15)
  shape('#ff9837',-23,-17,-15,-16,-10,-12,-14,-13,-12,-10)
  shape('#da9175',-29,tip+3,-25,-19,-20,-17,-24,-15,-22,-12,-26,-13,-26,-10,-29,-12)
  shape(cream,-29,tip+3,-25,-19,-20,-17,-25,-17,-25,-14,-28,-15)
  oval(ink,-1,-9,13,9)
  oval('#a5343a',-1,-9,12,8)
  oval(coat,0,-10,11,7)
  oval('#ff8437',4,-10,8,6)
  oval(ink,-6,-6,7,5)
  oval('#b53c35',-6,-6,6,4)
  oval('#ef642a',-6,-7,5,3)
  shape('#f5ac76',0,-17,12,-16,10,-8,6,-4,4,-8,3,-6)
  shape(cream,3,-16,12,-15,9,-9,7,-6,6,-10,5,-8)
  for (const x of [-5,3,11]) {
    oval(ink,x,-2,4,2)
    oval('#662638',x,-2,3,1)
    rect('#a84537',x+1,-3,2)
  }
  ctx.translate(0,breath)
  // Knotted scarf
  shape(ink,-8,-19,11,-20,13,-16,4,-12,-5,-13,-11,-9,-9,-15)
  shape('#386982',-8,-18,11,-19,11,-16,4,-13,-5,-14,-10,-11,-8,-15)
  rect('#76e0c1',3,-15,6)
  // Dark-tipped ears
  const left = -12 + sway
  shape(ink,left,-42,-8,-42,3,-34,-11,-25)
  shape('#ff8b33',left+1,-40,-8,-40,1,-33,-10,-28)
  shape('#78253f',left+2,-38,-2,-33,-9,-29)
  shape(ink,5,-34,15,-41,18,-41,17,-28)
  shape(rim,7,-33,16,-40,16,-29)
  shape('#ac3f40',10,-33,15,-37,14,-30)
  shape(ink,-12,-29,-7,-34,0,-36,10,-35,17,-31,20,-25,22,-24,20,-21,22,-21,
    13,-16,5,-15,-4,-16,-14,-21,-11,-21,-15,-24,-13,-24)
  shape('#bb3e33',-11,-29,-6,-33,0,-35,10,-34,16,-30,19,-25,20,-24,17,-21,11,-17,-3,-17,-13,-23)
  shape(coat,-9,-28,-4,-33,1,-35,11,-33,16,-30,19,-24,11,-17,-2,-19)
  shape('#ff8c31',-6,-30,2,-35,11,-33,16,-30,19,-24,14,-23,6,-19,5,-25)
  shape(rim,4,-35,12,-34,17,-30,20,-24,17,-26,13,-31)
  shape('#da8d70',-12,-24,-5,-25,3,-22,8,-24,11,-23,20,-24,17,-21,19,-21,11,-17,3,-16,-4,-18,-11,-21,-8,-21)
  shape(cream,-10,-24,-3,-24,3,-22,8,-24,13,-22,20,-24,16,-21,18,-21,11,-17,4,-17,-4,-20,-8,-21,-5,-21)
  rect(gleam,6,-23,5)
  eye(0,-26,closed)
  eye(13,-26,closed)
  rect(pink,-6,-23,4,2)
  rect(pink,16,-23,2)
  shape(ink,6,-24,11,-24,10,-22,8,-21)
  rect('#ffb075',7,-24,2)
  rect(ink,8,-21,1,2)
  rect(ink,5,-20,3)
  rect(ink,9,-20,2)
  rect(cream,-2,-31,3)
  rect(cream,12,-31,2)
  rect(shadow,-10,-22,4)
  rect(shadow,-8,-20,3)
  rect('#ffe690',19,-24,2)
  rect('#ffca64',17,-21,2)
  rect('#ffe690',13,-18,2)
}

function owl({ctx,rect,oval,shape,eye}, {sway,breath,closed,happy}) {
  const violet='#655080', gold='#ffa839'
  oval(ink,0,-12,14,11)
  oval(violet,0,-12,13,10)
  oval('#c28264',2,-12,10,9)
  oval(cream,3,-13,9,9)
  for (const [x,y] of [[-3,-13],[3,-13],[8,-13],[0,-9],[6,-9]]) {
    rect('#c37550',x-1,y,3)
    rect('#c37550',x,y+1)
  }
  for (const side of [-1,1]) {
    const x=side*6, wing=side*(happy ? 22+sway : 16)
    const tip=happy ? -18 : -5+sway
    shape(ink,side*9,-20,side*15,-18,wing,tip,side*11,-6,side*8,-10)
    shape('#50375e',side*10,-18,side*14,-17,wing-side,tip,side*10,-9)
    rect('#aa7b95',side*12-1,-13,3)
    rect('#aa7b95',side*13-1,-11,2)
    oval(ink,x,-2,5,2)
    for (const i of [-3,0,3]) {
      rect('#c46234',x+i,-4,2,4)
      rect(gold,x+i,-4,2,2)
    }
  }
  ctx.translate(0,breath)
  shape(ink,-16,-42,-14,-42,-6,-38,5,-38,16,-42,17,-40,14,-30,-13,-30)
  shape(violet,-15,-41,-3,-36,4,-36,16,-41,13,-30,-12,-30)
  oval(ink,0,-27,17,12)
  oval(violet,0,-27,16,11)
  oval('#886088',2,-28,14,10)
  shape('#d89982',4,-38,11,-36,15,-33,17,-27,14,-31,10,-34)
  for (const x of [-3,2,6]) rect('#e6a671',x,-36,2,2)
  for (const x of [-6,8]) {
    oval('#d58a62',x,-26,8,9)
    oval(cream,x,-26,7,8)
    eye(x+1,-27,closed,true)
    rect(pink,x-1,-20,3)
  }
  shape('#712d3d',-2,-24,2,-26,6,-24,2,-18)
  shape(gold,-1,-24,2,-25,5,-24,2,-20)
  rect(gleam,1,-24,2)
  shape('#39213c',-15,-37,0,-33,2,-29,-2,-31,-8,-34)
  shape('#39213c',2,-29,4,-33,15,-37,10,-34,6,-32)
  rect(rim,16,-30,1,7)
  rect(rim,15,-23,1,2)
  rect(rim,13,-20,2)
}

function bunny({ctx,rect,oval,shape,eye}, {sway,breath,closed}) {
  const fur='#ffe7d0', shade='#cf9caa', violet='#8b617f'
  oval(ink,-13,-8,6,6)
  oval(shade,-13,-8,5,5)
  oval(fur,-14,-9,4,3)
  oval(ink,-1,-10,12,10)
  oval(violet,-1,-10,11,9)
  oval(shade,1,-10,9,8)
  oval(fur,4,-9,6,6)
  for (const x of [-6,8]) {
    oval(ink,x,-3,6,3)
    oval(shade,x,-3,5,2)
    oval(fur,x+1,-4,4,1)
    rect(violet,x+2,-3,1,2)
  }
  ctx.translate(0,breath)
  shape(ink,-8,-18,10,-17,9,-13,1,-12,-7,-14,-14,-10,-11,-15)
  shape('#c22857',-8,-17,10,-16,8,-14,1,-13,-7,-15,-13,-12,-10,-15)
  rect('#ff6b5b',0,-15,7)
  // Lean each ear independently, keeping its base connected to the head.
  for (const side of [-1,1]) {
    const x=side*5, tip=side*10 + sway, top=side===1 ? -50 : -48
    shape(ink,x-4,-29,tip-4,top+5,tip-2,top,tip+2,top,tip+5,top+5,x+5,-29)
    shape(shade,x-3,-29,tip-3,top+5,tip-1,top+1,tip+2,top+1,tip+4,top+4,x+4,-29)
    shape(fur,x,-29,tip-1,top+2,tip+2,top+2,tip+4,top+5,x+4,-29)
    shape('#e3798a',x-1,-31,tip-1,top+6,tip+1,top+4,tip+2,top+7,x+2,-31)
  }
  oval(ink,1,-25,15,10)
  oval(shade,1,-25,14,9)
  oval(fur,3,-25,12,9)
  oval(gleam,6,-26,8,7)
  rect(rim,15,-27,1,6)
  rect(rim,13,-30,2)
  rect(rim,12,-19,2)
  eye(-3,-26,closed)
  eye(10,-26,closed)
  rect('#9e405c',3,-24,3,2)
  rect(pink,4,-24,2)
  rect(ink,4,-22,1,2)
  rect(ink,2,-21,2)
  rect(ink,5,-21,2)
  oval(pink,-8,-22,2,1)
  oval(pink,12,-22,2,1)
  for (const x of [-16,13]) {
    rect('#82495e',x,-23,5)
    rect('#82495e',x,-21,3)
  }
  for (const x of [-2,8]) {
    oval(ink,x,-11,3,3)
    oval(shade,x,-11,2,2)
    oval(fur,x+1,-11,1,2)
  }
}

function frog({ctx,rect,oval,shape,eye}, {sway,breath,closed}) {
  const leaf='#7bb84f', mint='#cae874', fern='#358463'
  oval(ink,0,-11,14,11)
  oval(leaf,0,-11,13,10)
  oval(cream,1,-10,10,8)
  for (const side of [-1,1]) {
    const x=side*13
    oval(ink,x,-7,6,6)
    oval(fern,x,-7,5,5)
    oval(leaf,x+1,-8,4,4)
    oval(mint,x+2,-10,2,1)
    for (let i=0;i<3;i++) {
      oval(ink,side*(8+3*i),-2,2,2)
      rect('#b8cb58',side*(8+3*i)-1,-3,3,2)
    }
    shape(fern,side*6,-14,side*10,-14,side*8,-3,side*5,-3)
    oval(mint,side*6,-3,2,1)
  }
  ctx.translate(0,breath)
  const x=sway-1
  shape(ink,-2,-29,x-2,-38,x-7,-38,x-9,-44,x-4,-44,x,-40,x+4,-44,x+10,-44,x+9,-39,x+2,-37,1,-30)
  shape('#83ca63',-2,-29,x-1,-39,x-6,-39,x-8,-43,x-4,-43,x,-39,x+4,-43,x+9,-43,x+7,-40,x+1,-38,0,-30)
  rect(mint,x+4,-43,4)
  oval(ink,0,-22,17,10)
  oval(fern,0,-22,16,9)
  oval(leaf,2,-22,14,9)
  oval(mint,2,-24,10,6)
  oval('#f3df94',2,-19,12,5)
  for (const n of [-9,10]) {
    oval(ink,n,-29,7,8)
    oval(leaf,n,-29,6,7)
    oval(mint,n+1,-30,5,6)
    eye(n+1,-29,closed,true)
    oval(pink,n+1,-21,2,1)
  }
  rect(ink,-3,-18,10)
  rect(ink,-5,-19,2)
  rect(ink,7,-19,2)
  rect(ink,-6,-20)
  rect(ink,9,-20)
  rect('#ffe477',16,-31,1,7)
  rect('#ffe477',14,-23,2)
  rect('#ffde5a',13,-10,3)
  rect(fern,0,-23)
  rect(fern,4,-23)
}

const visitors = { fox, owl, bunny, frog }

export function drawCompanion(ctx, id, x, y, t=0, celebrating=false) {
  if (!Object.hasOwn(visitors,id)) return
  const tools = brushes(ctx)
  const happy = celebrating && Math.sin(t*5) > -.2
  const jump = celebrating ? Math.round(4*Math.max(0, Math.sin(t*6))) : 0
  const sway = Math.round(Math.sin(t*2.2))
  const breath = Math.round(.62*Math.sin(t*2.8))
  const closed = happy || (t+1.3) % 4.1 < .15
  ctx.save()
  ctx.translate(Math.round(x),Math.round(y))
  tools.oval('#3f143399',0,0,19-jump,3)
  ctx.translate(0,-jump)
  visitors[id](tools, {sway, breath, closed, happy})
  ctx.restore()
}
