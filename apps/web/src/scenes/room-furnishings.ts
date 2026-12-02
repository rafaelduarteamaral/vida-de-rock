import { FLOOR_TINTS, WALL_TINTS, type Career } from '@vida-musical/shared';
import { ctx2d, h } from '../core/dom';

/** Aplica os acabamentos nos pixels do móvel, conservando o sombreado do cenário. */
type RoomArt = HTMLImageElement | HTMLCanvasElement;
interface FrameLayout { cell: number; region: readonly [number, number, number, number] }
export function furnishRoom(image: RoomArt, career: Career, layout?: FrameLayout): RoomArt {
  const e = career.equipped;
  if (!(e.parede || e.piso || e.cama || e.mesa || e.amp || e.instrumento === 'guitarra-rubi')) return image;
  // A cor da parede vai só no fundo do quarto (layout ausente = quarto_vazio.png). Os móveis e as folhas
  // de animação são recortes com fundo transparente: o bege deles (travesseiro, caixas, cúpula) não é parede.
  const wall = e.parede && !layout ? WALL_TINTS[e.parede] : undefined;
  const floor = e.piso ? FLOOR_TINTS[e.piso] : undefined;
  const canvas = h('canvas', {width:image.width,height:image.height});
  const ctx = ctx2d(canvas);
  ctx.drawImage(image,0,0);
  const pixels = ctx.getImageData(0,0,canvas.width,canvas.height);
  const data = pixels.data;
  for (let row=0; row<canvas.height; row++) for (let col=0; col<canvas.width; col++) {
    const i=(row*canvas.width+col)*4;
    const x=layout ? layout.region[0]+(col%layout.cell)*layout.region[2]/layout.cell : col;
    const y=layout ? layout.region[1]+(row%layout.cell)*layout.region[3]/layout.cell : row;
    const r=data[i]!, g=data[i+1]!, b=data[i+2]!;
    if (wall && y<565 && r>210 && g>140 && g<211 && b<g-18) {
      data[i]=g*wall[0];data[i+1]=g*wall[1];data[i+2]=g*wall[2];
    } else if (floor && y>645 && r>g*1.35 && g>b*1.3) {
      data[i]=r*floor[0];data[i+1]=g*floor[1];data[i+2]=b*floor[2];
    } else if(e.cama && x>1130 && x<1373 && y>510 && y<615 && g>b*1.35 && g>=r*.82) {
      data[i]=g*.64;data[i+1]=g*.88;data[i+2]=g*1.4;
    } else if(e.mesa && x>1425 && x<1560 && y>524 && y<647 && r>g*1.4) {
      data[i]=r*1.15;data[i+1]=g*1.32;data[i+2]=b*.88;
    } else if(e.amp && x>831 && x<948 && y>543 && y<642 && Math.max(r,g,b)<150 && r>40) {
      data[i]=e.amp==='combo'?r*.76:r*1.45;data[i+1]=g*1.25;data[i+2]=e.amp==='combo'?b*1.35:b*.81;
    } else if(e.instrumento==='guitarra-rubi' && x>725 && x<801 && y>540 && y<635 && r>g*1.3) {
      data[i]=r*1.2;data[i+1]=g*.48;data[i+2]=b*.84;
    }
  }
  ctx.putImageData(pixels,0,0);
  return canvas;
}
