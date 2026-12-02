import * as fs from 'node:fs';
import * as path from 'node:path';
import dedent from 'dedent';
import { specialDasher } from './special.js';
import type { PieceSet, RoleDict } from './types.js';
import {
  categorizePieceSets,
  colors,
  dasherCss,
  dasherWrapCss,
  readImageAsBase64,
  types,
} from './util.js';

const roleDict: RoleDict = {
  FU: 'pawn',
  GY: 'tama',
  HI: 'rook',
  KA: 'bishop',
  OU: 'king',
  TO: 'tokin',
};

function classesWithOrientation(color: string, role: string, flipped: boolean): string {
  if (flipped) {
    if (color === 'sente') {
      return dedent`.v-dobutsu .sg-wrap.orientation-gote piece.${role}.gote,
      .v-dobutsu .hand-bottom piece.${role}.gote,
      .spare-bottom.v-dobutsu piece.${role}.gote`;
    } else {
      return dedent`.v-dobutsu .sg-wrap.orientation-gote piece.${role}.sente,
      .v-dobutsu .hand-top piece.${role}.sente,
      .spare-top.v-dobutsu piece.${role}.sente`;
    }
  } else {
    if (color === 'sente') {
      return dedent`.v-dobutsu .sg-wrap.orientation-sente piece.${role}.sente,
      .v-dobutsu .hand-bottom piece.${role}.sente,
      .spare-bottom.v-dobutsu piece.${role}.sente`;
    } else {
      return dedent`.v-dobutsu .sg-wrap.orientation-sente piece.${role}.gote,
      .v-dobutsu .hand-top piece.${role}.gote,
      .spare-top.v-dobutsu piece.${role}.gote`;
    }
  }
}

function classes(color: string, role: string): string {
  if (color === 'sente') {
    // facing up
    if (role === 'king') {
      return dedent`.v-dobutsu .sg-wrap.orientation-gote piece.king.gote,
      .spare-bottom.v-dobutsu piece.king.gote`;
    } else if (role === 'tama') {
      return dedent`.v-dobutsu piece.king.sente,
      .v-dobutsu .sg-wrap.orientation-sente piece.king.sente,
      .spare-bottom.v-dobutsu piece.king.sente`;
    } else {
      return dedent`.v-dobutsu piece.${role}.sente,
      .v-dobutsu .sg-wrap.orientation-sente piece.${role}.sente,
      .v-dobutsu .sg-wrap.orientation-gote piece.${role}.gote,
      .v-dobutsu .hand-bottom piece.${role}.gote,
      .spare-bottom.v-dobutsu piece.${role}`;
    }
  } else {
    // facing down
    if (role === 'king') {
      return dedent`.v-dobutsu piece.king.gote,
      .v-dobutsu .sg-wrap.orientation-sente piece.king.gote,
      .spare-top.v-dobutsu piece.king.gote`;
    } else if (role === 'tama') {
      return dedent`.v-dobutsu .sg-wrap.orientation-gote piece.king.sente,
      .spare-top.v-dobutsu piece.king.sente`;
    } else {
      return dedent`.v-dobutsu piece.${role}.gote,
      .v-dobutsu .sg-wrap.orientation-sente piece.${role}.gote,
      .v-dobutsu .sg-wrap.orientation-gote piece.${role}.sente,
      .v-dobutsu .hand-top piece.${role},
      .spare-top.v-dobutsu piece.${role}`;
    }
  }
}

// Holodori artwork stays tied to the piece's owner instead of swapping with
// board orientation. The asymmetric prawn pieces have a second, mirrored
// artwork for the flipped board, selected through the orientation class.
const holodoriFlippedRoles = new Set(['FU', 'TO']);

function holodoriFallbackClasses(color: string, role: string): string {
  return `.v-dobutsu piece.${role}.${color}`;
}

function holodoriClasses(color: string, role: string, flipped: boolean): string {
  const orientation = flipped ? 'gote' : 'sente';
  const hand = (orientation === 'sente') === (color === 'sente') ? 'bottom' : 'top';
  return `.v-dobutsu .sg-wrap.orientation-${orientation} piece.${role}.${color},
.v-dobutsu .sg-hand-wrap.orientation-${orientation}.hand-${hand} piece.${role}.${color},
.spare-${hand}.v-dobutsu piece.${role}.${color}`;
}

function withDobutsu4x4(css: string): string {
  if (!css.includes('.v-dobutsu')) return css;
  return `${css},\n${css.replaceAll('.v-dobutsu', '.v-dobutsu4x4')}`;
}

function withPseudoElement(css: string): string {
  return css
    .split(/\s*,\s*/)
    .map(selector => `${selector.trim()}::after`)
    .join(',\n');
}

// Holodori keeps both sides upright: the board wrap is rotated by the page,
// including the captured hand pieces, so all artwork is counter-rotated on a
// pseudo element. Editor spares live outside the wrap and remain unrotated.
const holodoriBaseCss = dedent`
  .v-dobutsu piece,
  .v-dobutsu4x4 piece { background-image: none !important; }
  .v-dobutsu piece::after,
  .v-dobutsu4x4 piece::after {
    content: '';
    position: absolute;
    inset: 0;
    background-position: center;
    background-repeat: no-repeat;
    background-size: 100% 100%;
    transform: rotate(-90deg);
    pointer-events: none;
  }
  .spare-bottom.v-dobutsu piece::after,
  .spare-top.v-dobutsu piece::after,
  .spare-bottom.v-dobutsu4x4 piece::after,
  .spare-top.v-dobutsu4x4 piece::after { transform: none; }
`;

// piece set name: [set classes]
const pieceSetNameCls: Record<string, string> = {};

function extraCss(pieceSet: PieceSet): string {
  const cssClasses: string[] = [];

  // extension
  if (pieceSet.ext === 'png') {
    cssClasses.push(
      '.v-dobutsu piece { will-change: transform !important; background-repeat: unset !important; }',
    );
  }

  // name
  const cls = pieceSetNameCls[pieceSet.name];
  if (cls) {
    cssClasses.push(`.v-dobutsu piece { ${cls} }`);
  }

  return cssClasses.join('\n');
}

export function dobutsu(sourceDir: string, destDir: string): void {
  const pieceSets = categorizePieceSets(sourceDir);
  const roles = Object.keys(roleDict);
  const rolesWithoutTama = roles.filter(role => roleDict[role] !== 'tama');

  for (const pieceSet of pieceSets.regular) {
    const holodori = pieceSet.name === 'holodori';
    const cssClasses = holodori ? [holodoriBaseCss] : [];
    cssClasses.push(
      ...colors.flatMap(color =>
        roles.flatMap(role => {
          const prefix = color === 'sente' ? '0' : '1';
          const root = roleDict[role];
          const rule = (piece: string, rawCls: string): string => {
            const file = path.join(sourceDir, pieceSet.name, `${piece}.${pieceSet.ext}`);
            const base64 = readImageAsBase64(file);
            const cls = holodori
              ? withPseudoElement(withDobutsu4x4(rawCls))
              : withDobutsu4x4(rawCls);
            return `${cls} {background-image:url('data:image/${types[pieceSet.ext]}${base64}')!important;}`;
          };

          if (!holodori) return [rule(`${prefix}${role}`, classes(color, root))];

          return [
            rule(`${prefix}${role}`, holodoriFallbackClasses(color, root)),
            rule(`${prefix}${role}`, holodoriClasses(color, root, false)),
            ...(holodoriFlippedRoles.has(role)
              ? [rule(`${prefix}${role}_`, holodoriClasses(color, root, true))]
              : []),
          ];
        }),
      ),
    );

    cssClasses.push(withDobutsu4x4(extraCss(pieceSet)));
    cssClasses.push(''); // trailing new line

    fs.writeFileSync(path.join(destDir, `${pieceSet.name}.css`), cssClasses.join('\n'));
  }

  for (const pieceSet of pieceSets.bidirectional) {
    const cssClasses = ['-1', '']
      .flatMap(up =>
        colors.flatMap(color =>
          rolesWithoutTama.map(role => {
            const piece = `${color === 'sente' ? '0' : '1'}${role}${up}`;
            const file = path.join(sourceDir, pieceSet.name, `${piece}.${pieceSet.ext}`);
            const base64 = readImageAsBase64(file);
            const cls = withDobutsu4x4(
              classesWithOrientation(color, roleDict[role], up.length !== 0),
            );
            return `${cls} {background-image:url('data:image/${types[pieceSet.ext]}${base64}')!important;}`;
          }),
        ),
      )
      .filter(css => css !== '');

    cssClasses.push(withDobutsu4x4(extraCss(pieceSet)));
    cssClasses.push(''); // trailing new line

    fs.writeFileSync(path.join(destDir, `${pieceSet.name}.css`), cssClasses.join('\n'));
  }

  const dasher: string[] = [];
  for (const pieceSet of [...pieceSets.regular, ...pieceSets.bidirectional]) {
    const file = path.join(sourceDir, pieceSet.name, `0OU.${pieceSet.ext}`);

    dasher.push(dasherCss(file, pieceSet, 'dobutsu'));

    const cls = pieceSetNameCls[pieceSet.name];
    if (cls) dasher.push(dasherWrapCss(cls, pieceSet, 'dobutsu'));
  }
  dasher.push(...specialDasher('dobutsu', sourceDir));

  fs.writeFileSync(path.join(destDir, 'lishogi.dasher.css'), dasher.join('\n'));
}
