import { mix } from './colour.ts';
import { cos, PI, repeat, round, sin, type Pen } from './draw.ts';
import { COLD, HOT, LAMP, type SceneFamily } from './palettes.ts';

// One function per family of scenes. Each draws four compositions (`shot`) on a stage of 1280 x 720:
// the subject stands in the right half, so the text at the left and at the bottom stays free.
// Short names on purpose: a, b are a place, k a size, d path data.
function orbit(pen: Pen) {
  const {
    gradient, ice, air, fill, box, night, top, far, lit, ellipse, tilt, thumb, halo, fillFine, between, pt, ink, stars, x, lightY,
    shot, dx, disc, random, strokeFine, stroke, flash, mid, ramp, place, scale, mirror,
  } = pen;
  const blue = gradient([[0, '#eaffff'], [0.34, ice, 0.6], [1, air, 0]], true);
  fill(box(-2, -70, 1285, 880), gradient([[0, night], [0.46, mix(top, air, 0.39)], [0.73, far], [1, lit]], false, '', top));
  ellipse(546, 292, 930, 148, blue, 0.79, -21 + tilt);
  if (!thumb) {
    ellipse(394, 272, 666, 114, halo, 0.46, -23 + tilt);
    for (let v = 0; v < 3; v++)
      fillFine(repeat(37, () => {
        const a = between(-190, 1120), b = between(-100, 100) + 510 - 0.48 * a, d = between(28, 220);
        return 'M' + pt(a, b) + 'q' + pt(d * 0.34, -d * 0.25) + ' ' + pt(d, -d * 0.5) + 'q' + pt(-d * 0.68, d * 0.38) + ' ' + pt(-d, d * 0.5);
      }), v === 0 ? ink : ice, 0.11);
  }
  stars(340, 670);
  const a = x + 26, b = lightY + 60, r = [253, 179, 142, 211][shot]!, alpha = -2.28 + dx / 226;
  const edge = gradient([[0, night], [0.64, ink], [0.83, far], [0.95, ice], [1, HOT]], true, 'cx="' + (0.5 - 0.19 * cos(alpha)).toFixed(2) + '" cy="' + (0.5 - 0.19 * sin(alpha)).toFixed(2) + '" r=".7"');
  if (shot === 2) {
    disc(a + 146, b - 70, 137, edge);
    if (!thumb)
      ellipse(a + 143, b - 77, 200, 200, blue, 0.4);
  }
  ellipse(a, b, r + 109, r + 109, thumb ? halo : gradient([[0, air, 0], [0.69, ice, 0.93], [1, air, 0]], true));
  disc(a, b, r + 2, COLD);
  disc(a, b, r, edge);
  if (!thumb) {
    let motes = '';
    for (let k = 0; k < 95; k++) {
      const t = alpha + 1.1 * (random() - 0.5), rr = r * (0.73 + 0.22 * random());
      motes += 'M' + pt(a + cos(t) * rr, b + sin(t) * rr) + 'l' + pt(between(1, 6), -1);
    }
    strokeFine(motes, LAMP, 1.5, 0.55);
    strokeFine(repeat(35, () => {
      const h = between(-r * 0.65, r * 0.65), q = Math.sqrt(r * r - h * h), u = between(-q, -q * 0.35);
      return 'M' + pt(a + u * 0.96, b + h) + 'l' + pt(between(7, 57), between(-12, 0));
    }), ink, 4, 0.16);
  }
  if (shot === 1 || shot === 3) {
    const d = 'M' + pt(a - r * 0.94, b - r * 0.34) + 'c-492 327 849 -92 459 -126';
    stroke(d, ice, 18, 0.48);
    strokeFine(d, HOT, 2, 0.87);
  }
  flash(a + r * cos(alpha), b + r * sin(alpha), 1.65, blue);
  if (!thumb) {
    disc(449, 236, 38, edge);
    ellipse(418, 209, 74, 74, blue, 0.34);
  }
  const shore = 'M-20 515Q779 720 1300 365';
  fill(shore + 'V810H-20Z', gradient([[0, ice], [0.29, air], [0.53, ink], [1, night]], false, '', mid));
  stroke(shore, COLD, 4);
  flash(1090, 482, 1.29);
  const ship = (small = false) => {
    fill('M-865 218L-70 9 -865 238ZM-851 250L-53 34 -857 264Z', ice, 0.48);
    strokeFine('M-830 210L-71 12M-850 250L-60 31', COLD, 2, 0.74);
    if (shot === 1) {
      fill('M-30 -14L136 -37 92 -12 -41 26 -102 22ZM-45 -28L-107 -99 -27 -105 20 -41ZM4 29L87 9 139 74 54 87Z', night);
      stroke('M-102 -95L-28 -103 21 -41M-90 13L136 -37M4 29L86 9 139 74', COLD, 4);
      strokeFine('M-21 -17L29 33M-68 -101L-6 -33M41 21L96 80', ice, 4);
    }
    else if (shot === 2) {
      fill('M-124 57Q-20 -1 97 -156Q51 -14 167 12L4 19 29 -30Z', ramp(ice, far, ice));
      fill('M97 -156Q56 -6 167 12L41 -2 -101 55 37 -25Z', ink);
      stroke('M-124 57Q-20 -1 97 -156L41 -2 167 12', HOT, 2);
    }
    else {
      fill('M-134 2L-17 -16 54 -18 174 -58 111 -19 194 -11 117 3 54 2 -109 84 -61 28 -127 39 -70 12Z', night);
      fill('M-134 2L54 -18 174 -58 69 -13 -71 13ZM-108 84L-24 16 110 -7 32 9ZM111 -19L194 -11 68 -3Z', ramp(COLD, far, ice));
      stroke('M-132 2L54 -18 174 -58M111 -19L194 -11M-108 84L-24 16 110 -7', COLD, 2);
      strokeFine('M8 1L54 -5M61 -5L77 -7', LAMP, 2.5);
    }
    if (small)
      return;
    flash(-78, 12, 0.84, blue);
    if (!thumb)
      flash(-55, 34, 0.55, blue);
  };
  place(x - 10, 332, scale, ship, -7 + tilt, mirror);
  if (shot === 3 && !thumb) {
    place(x - 201, 263, 0.37, () => ship(true), -7 + tilt, mirror);
    place(x + 142, 419, 0.26, () => ship(true), -7 + tilt, mirror);
  }
}

function city(pen: Pen) {
  const {
    backdrop, pool, thumb, ellipse, halo, stroke, rim, wisps, ink, between, pt, fill, strokeFine, far, lightX, mid, shot, x, flash,
    water, dots, night, box, place, scale, marks, tilt, ice,
  } = pen;
  backdrop(false);
  const neon = pool('#ffeeef', '#ff4876'), cyan = pool('#efffff', '#17cdff');
  if (thumb) {
    ellipse(704, 333, 460, 131, halo, 0.71);
    stroke('M888 430h42m-54 10h37m96 15h21m42 -16h31m-485 13h39m51 -23h29', rim, 5);
    ellipse(1053, 403, 59, 167, halo, 0.68);
  }
  if (!thumb) {
    ellipse(616, 326, 663, 135, neon, 0.69);
    ellipse(1137, 245, 201, 382, cyan, 0.66);
    wisps(136, ink, -0.04);
  }
  function towers(y: number, n: number, height: number, c: string, detail = false) {
    let d = '', dots1 = '', dots2 = '', sign = '', b = 0;
    for (let a = 0; a < n; a++) {
      const k = round(1300 / n) + 1, h = between(0.21 * height, height), v = y - h, t = between(4, k * 0.38);
      d += 'M' + pt(b, y) + 'v-' + h + 'h' + t + 'v-' + t + 'h' + round(k - t * 1.7) + 'v' + t + 'H' + (b + k) + 'V' + y + 'Z';
      if (!thumb && detail) {
        if (a % 3 === 0)
          sign += 'M' + pt(b + 4, v + 6) + 'v' + between(19, 74);
        for (let r = 0; r < 8; r++) {
          const q = 'M' + pt(b + between(3, k - 10), between(v + 4, y - 5)) + 'h' + between(1, 8);
          if (r % 3)
            dots1 += q;
          else
            dots2 += q;
        }
      }
      b += k - 1;
    }
    fill(d, c);
    if (thumb && detail) {
      stroke('M426 322v54m162 -86v35m99 46v34m398 -73v34m53 14v29', COLD, 8);
      stroke('M705 342h24m174 -17h21m-120 21h12m-125 -15h19m309 32h17', rim, 6);
    }
    strokeFine(dots1, rim, 2, 0.83);
    strokeFine(dots2, COLD, 3, 0.83);
    strokeFine(sign, '#ff5b79', 5);
  }
  towers(428, thumb ? 17 : 33, 199, far);
  if (!thumb)
    ellipse(lightX, 354, 799, 158, halo, 0.87);
  towers(435, thumb ? 14 : 25, 148, mid, true);
  if (shot === 3) {
    fill('M' + pt(x - 69, 431) + 'l22 -199 20 -6 12 -82 13 -63 7 63 11 82 23 6 21 199Z', ink);
    stroke('M' + pt(x, 85) + 'v118m-46 58h89', COLD, 5);
    flash(x, 219, 1.3, thumb ? halo : neon);
  }
  water(432, lightX, '#ff7997');
  if (!thumb) {
    for (let k = 0; k < 4; k++) {
      const a = [362, 585, 965, 1164][k]!;
      ellipse(a, 477, 85, 181, k % 2 ? cyan : neon, 0.79);
      strokeFine(dots(25, () => [between(a - 26, a + 30), between(434, 610), between(3, 30)]), k % 2 ? COLD : '#ff7895', 3, 0.77);
    }
  }
  const deck = 'M-30 467L1310 352';
  if (shot === 0 || shot === 1) {
    const b = x - 351, V = x + 20;
    let d = 'M-20 404Q' + pt(b - 55, 357) + ' ' + pt(b, 246) + 'Q' + pt((b + V) / 2, 448) + ' ' + pt(V, 140) + 'Q1134 400 1300 291';
    if (shot === 1)
      d = 'M-20 411L' + pt(b, 246) + ' ' + pt(b + 116, 400) + ' ' + pt(V, 132) + ' 1300 351';
    stroke(d, ink, 7);
    strokeFine(d, rim, 2, 0.92);
    strokeFine(repeat(42, k => {
      const t = k / 42, a = b + t * (V - b), q = 246 * (1 - t) ** 2 + 896 * (1 - t) * t + 140 * t * t;
      return 'M' + pt(a, shot ? 383 - Math.abs(t - 0.4) * -6 : q) + 'V' + round(464 - 0.086 * a);
    }), ink, 3);
    for (const [a, h, y] of [[b, 246, 495], [V, 137, 548]] as const) {
      fill('M' + pt(a - 51, y) + 'l17 -18 18 -' + (y - h - 18) + 'h29l19 ' + (y - h - 18) + ' 20 18Z', night);
      strokeFine('M' + pt(a - 13, h) + 'L' + pt(a - 32, y - 22), COLD, 4);
      if (!thumb)
        flash(a, h, 0.52, neon);
    }
    if (shot === 1)
      strokeFine(repeat(22, i => 'M' + pt(V, 141) + 'L' + pt(V - 320 + i * 30, 461 - (V - 320 + i * 30) * 0.086)), ink, 3, 0.95);
  }
  else {
    fill(repeat(8, i => box(i * 193, 456 - i * 16, 33, 194)), night);
    if (shot === 2)
      place(x, 346, scale, () => {
        fill('M-460 -23H120Q154 -21 180 17H-460Z', ink);
        fill(repeat(12, i => box(i * 49 - 440, -14, 38, 17)), rim);
        flash(161, 8, 1.23);
      }, -5);
  }
  if (thumb)
    ellipse(lightX, 464 - 0.086 * lightX, 150, 65, halo);
  stroke(deck, night, 22);
  stroke(deck, rim, 3);
  strokeFine('M-20 447L1310 333', ink, 3);
  strokeFine(repeat(47, i => 'M' + pt(i * 28, 445 - 0.086 * i * 28) + 'v15'), ink, 2);
  if (!thumb) {
    flash(lightX, 464 - 0.086 * lightX, 1.22, neon);
    fill('M0 157H121V305H197V650H0ZM1281 210H1208V599H1281Z', night);
    strokeFine('M134 311V442M1219 237V397', COLD, 5);
    strokeFine(repeat(marks * 2, () => 'M' + pt(between(0, 1360), between(-20, 715)) + 'l' + pt(tilt - 4, between(19, 47))), ice, 1, 0.38);
  }
  fill('M0 535L228 506 447 595 669 629 1280 539V810H0Z', night);
}

function beacon(pen: Pen) {
  const {
    backdrop, ridge, far, mid, water, lightX, thumb, birds, ellipse, halo, shot, fill, ramp, night, ink, haze, fillFine, strokeFine,
    rim, x, place, scale, air, stroke, gradient, lit, top, flash, mirror,
  } = pen;
  backdrop();
  ridge(422, 68, far, 0.6);
  ridge(458, 70, mid);
  water(436, lightX);
  if (!thumb) {
    birds(598, 227);
    ellipse(695, 431, 617, 55, halo, 0.53);
  }
  const boat = shot === 3;
  const rock = 'M-10 735L310 625 485 593 558 557 622 554 645 477 712 460 720 387 750 376 797 367 982 364 1042 378 1102 422 1135 476 1201 500 1290 501V810H-10Z';
  if (!boat) {
    fill(rock, ramp(mid, night, ink));
    fill('M620 553L645 477 714 460 720 387 759 376 810 369 978 365 865 387 811 441 750 448 715 502 663 513 638 563 543 579Z', haze, 0.7);
    fillFine('M673 583L731 466 757 459 788 421 827 411 766 541ZM796 635L902 468 869 598 1050 519 1103 609Z', ink, 0.78);
    strokeFine('M501 593L620 575 694 544M653 515L681 485 719 474 764 424 798 413M819 396L936 371', rim, 3, 0.8);
  }
  const tx = boat ? x : 893, ty = boat ? 489 : 388;
  place(tx, ty, scale, () => {
    if (shot === 1) {
      fill('M-100 9L-91 -78 -72 -95 -55 -199 -19 -205 5 -126 24 -98 36 4ZM51 5L62 -84 87 -123 121 -116 131 -51 149 6Z', ink);
      fill('M-96 -55L-55 -199 -19 -205 -46 -168 -57 -67ZM54 -47L87 -123 121 -116 93 -94Z', haze);
      birds(-114, -211);
    }
    else {
      if (boat) {
        fill('M-200 -57L181 -68 130 -6 -103 -5 -170 -22Z', ink);
        fill('M-182 -47H166L151 -35H-163Z', air);
        stroke('M-116 -56V-190M-117 -171L6 -135 164 -65M-116 -177L-179 -55', ink, 5);
      }
      const zoom = shot === 2 ? 0.66 : boat ? 0.67 : 1;
      place(0, boat ? -62 : 0, zoom, () => {
        if (!thumb)
          fill('M-9 -216L-687 -288 -688 -158Z', gradient([[0, HOT, 0.72], [1, lit, 0]], false, 'x1="1" x2="0"'), 0.68);
        fill('M-50 0L-25 -189H25L50 0ZM-38 -185V-195H-25V-229H-34L-4 -250V-269H1V-250L34 -229H25V-195H38V-185Z', ink);
        fill('M-45 -7L-24 -185H-3L-12 -7Z', ramp(rim, haze, haze));
        fillFine('M-28 -156H-4L-6 -132H-31ZM-35 -98H-7L-9 -73H-39Z', top);
        fill('M-19 -223H19V-197H-19Z', HOT);
        strokeFine('M-37 -188V-204H39V-188M4 -222V-193', night, 3);
        flash(-6, -212, 1.55);
      });
      if (boat) {
        fill('M-94 -51V-93H85V-53Z', ink);
        strokeFine('M-61 -75H-11M24 -75H53', LAMP, 6);
        return;
      }
      fill('M-149 0V-50L-89 -88 -44 -58H99V-78H111V-59L139 -43V0Z', ink);
      fill('M-131 -39h14v19h-14ZM-100 -39h14v19h-14ZM62 -38h23v15H62Z', LAMP);
      strokeFine('M-157 -47L-89 -91 -49 -61H103L139 -42', rim, 3);
    }
  }, 0, mirror);
  if (!thumb) {
    strokeFine('M12 593Q174 565 274 575T526 561M153 649Q303 604 438 612T620 576', rim, 5, 0.67);
    fill('M0 573L123 607 248 629 400 719 1090 630 1280 524V810H0Z', night);
  }
}

function wood(pen: Pen) {
  const {
    backdrop, ellipse, lightX, halo, disc, lightY, ramp, lit, rim, thumb, birds, ridge, far, plane, grove, fill, mid, night, ink,
    shot, place, x, scale, stroke, strokeFine, mirror, flash, pt, pine, between, dots,
  } = pen;
  backdrop(false);
  ellipse(lightX, 309, 243, 300, halo, 0.94);
  disc(lightX, lightY, 92, ramp(HOT, lit, rim));
  if (!thumb) {
    birds(603, 193);
    ridge(411, 101, far, plane);
  }
  grove(509, far, thumb ? 11 : 20, 240);
  if (!thumb) {
    ellipse(935, 412, 727, 208, halo, 0.86);
    fill('M941 45L344 624 517 591ZM1009 33L597 610 746 598ZM910 52L155 681 348 586Z', rim, 0.19);
    grove(547, mid, 13, 246);
    ellipse(816, 464, 577, 97, halo, 0.85);
  }
  fill('M-20 465Q341 556 594 461T1290 471V810H-20Z', ramp(mid, night, ink));
  const edge = 'M0 347Q328 640 587 490Q884 368 1280 487V810H0Z';
  fill(edge, ink);
  if (shot === 0) {
    place(x, 422, scale, () => {
      fill('M-123 -105L-92 -94Q-66 -107 -10 -96Q19 -99 33 -129L43 -161 31 -173 51 -170 67 -174 80 -163 109 -157 103 -147 73 -144 57 -99Q54 -70 28 -61L32 -6 38 1H24L14 -51 7 -56 -14 2H-26L-12 -59Q-49 -50 -70 -65L-93 -45 -80 -3 -92 1 -107 -48 -99 -79Z', night);
      stroke('M59 -163Q21 -203 39 -246M39 -204Q10 -206 0 -236M22 -212L17 -245M39 -218L56 -250M63 -167Q104 -176 110 -216M83 -175L86 -219M105 -200L128 -218M42 -186L49 -212', night, 6);
      strokeFine('M-95 -94Q-65 -107 -9 -96Q19 -99 33 -129L43 -161M69 -173L82 -162 109 -157', rim, 3);
    }, 0, mirror);
  }
  else if (shot === 1) {
    fill('M745 446L889 293 1063 443Z', ramp(HOT, LAMP, LAMP));
    fill('M779 442L889 295 866 433ZM889 295L1025 439H959Z', ink);
    stroke('M728 445L905 275M869 272L1072 444', night, 6);
    flash(899, 410, 0.91);
  }
  else if (shot === 2) {
    place(x, 425, 1, () => {
      stroke('M-41 -161L43 15M35 -161L-43 6M-31 -166L-55 31M29 -164L54 35', ink, 12);
      fill('M-61 -151V-212H-82L0 -254 82 -212H61V-151Z', night);
      fill('M-49 -204H50V-176H-49Z', LAMP);
      flash(1, -189, 0.94);
      strokeFine('M-79 -141V-173H78V-141ZM-33 -208V-172M6 -211V-175M30 -211V-175', ink, 5);
    });
  }
  else {
    fill('M464 403Q738 303 930 309T1290 368V497H1192C1033 255 769 351 718 460Z', ink);
    stroke('M489 353Q895 173 1293 312M511 385Q895 212 1293 344', ink, 7);
    strokeFine(repeat(26, i => 'M' + pt(486 + 32 * i, 342 - 100 * sin(i * 0.11)) + 'v93'), ink, 5);
  }
  fill(pine(100, 702, 855) + pine(366, 642, 513) + pine(1230, 622, 626) + pine(1149, 569, 359), night);
  if (!thumb) {
    fill(pine(239, 687, 638, true) + pine(501, 581, 290, true) + pine(1068, 519, 204, true), ink);
    fill('M0 487L228 625 423 619 644 764 892 632 1290 484V810H0Z', night);
    strokeFine(repeat(64, i => 'M' + pt(588 + i * 9, 491 - 63 * sin(i * 0.053)) + 'l' + pt(between(-8, 8), between(-18, -3))), ink, 3);
    strokeFine(dots(47, () => [between(123, 1260), between(240, 662), 3]), lit, 3, 0.79);
    for (let i = 0; i < 4; i++)
      flash(between(190, 1193), between(397, 637), 0.25);
  }
}

function road(pen: Pen) {
  const {
    backdrop, thumb, wisps, rim, ridge, far, plane, fill, ramp, air, fillFine, lit, mid, night, ellipse, halo, x, pt, ink,
    strokeFine, dots, between, place, scale, shot, stroke, flash, haze, pool, mirror,
  } = pen;
  backdrop();
  if (!thumb) {
    wisps(286, rim, -0.018);
    ridge(383, 40, far, plane);
  }
  fill('M0 298L126 281 251 215 300 82 491 87 520 156 544 158 615 361 758 380 805 404 1012 392 1059 366 1109 245 1121 239 1144 186 1211 183 1245 291 1290 308V620H0Z', ramp(far, air, far));
  fillFine('M337 88L490 87 520 156 545 158 615 361 518 308 484 180 478 263 445 160 454 105ZM1112 255L1145 187 1171 186 1160 258 1114 306Z', lit, 0.8);
  fill('M0 84L119 102 179 266 284 336 398 361 461 396 559 404 717 432 1141 420 1280 335V810H0Z', ramp(mid, night, mid));
  if (!thumb) {
    fill('M0 393L394 438 1212 416 1280 390V695L369 524 0 531Z', air, 0.57);
    ellipse(871, 404, 592, 104, halo, 0.8);
  }
  const v = x - 11;
  fill('M-160 810L' + pt(v - 32, 426) + 'h52L1434 810Z', ramp(far, night, ink));
  fill('M-150 810L' + pt(v - 31, 426) + 'h5L48 810ZM1280 810L' + pt(v + 13, 426) + 'h5L1329 810Z', rim, 0.8);
  fill('M211 791L534 607 565 607 312 791ZM591 572L706 506 722 506 620 572ZM741 487L803 453 810 453 756 487Z', LAMP, 0.92);
  if (!thumb) {
    fill('M-40 714L728 474 628 490ZM0 596L627 463 593 464ZM1280 556L988 450 1280 521Z', lit, 0.6);
    strokeFine(dots(77, () => [between(0, 1280), between(433, 543), between(10, 89)]), LAMP, 1, 0.41);
    for (let u = 0; u < 4; u++) {
      const a = [135, 470, 645, 730][u]!, b = [553, 498, 462, 448][u]!, z = [367, 207, 113, 68][u]!;
      strokeFine('M' + pt(a, b) + 'v-' + z + 'm-' + round(z * 0.16) + ' 16h' + round(z * 0.32), ink, [13, 9, 6, 4][u]!);
    }
    strokeFine('M0 79L135 202Q292 357 470 307Q568 372 645 365L730 396 860 425M0 106L135 221Q294 377 470 323Q564 384 645 371', ink, 3);
  }
  place(x, 470, scale, () => {
    if (shot === 2) {
      fill('M35 -14V-232H54V-14ZM-64 -249H158V-146H-64Z', ink);
      stroke('M-54 -239H148V-156H-54Z', rim, 5);
      strokeFine('M-32 -198H110M82 -220L110 -198 82 -176', LAMP, 9);
      flash(102, -219, 0.84);
    }
    else if (shot === 3) {
      fill('M-79 0V-156Q-79 -182 -45 -182H2Q32 -182 32 -148V0ZM-83 -178V-193H39V-178Z', night);
      fill('M-58 -155H15V-96H-58Z', rim);
      stroke('M21 -128Q74 -124 68 -51T32 -33', ink, 10);
      flash(-14, -135, 0.74);
    }
    else {
      if (shot === 1) {
        fill('M-107 -34V-106A107 97 0 1 1 106 -106V-34Z', ink);
        ellipse(0, -117, 87, 79, ramp(haze, mid, far));
        strokeFine('M-72 -117H78M-40 -214V-56M-20 -213V-56', ink, 6);
      }
      if (shot === 1) {
        fill('M-111 -106L-125 -26H121L105 -105Z', ink);
        fill('M-98 -55H-59V-42H-98ZM62 -55H96V-42H62Z', '#ff6123');
        flash(-80, -48, 0.8);
        flash(79, -48, 0.8);
        return;
      }
      fill('M-138 -27V-70L-102 -79 -67 -129Q-1 -140 69 -129L101 -78 139 -69 135 -5H96V10H65V-4H-76V11H-105V-7H-129Z', night);
      fill('M-91 -81L-60 -121Q0 -127 62 -121L89 -81Z', ramp(far, air, air));
      strokeFine('M-137 -67L-102 -79 -67 -129Q-1 -140 69 -129L101 -78 139 -69M-95 -72H104M-128 -17H130', rim, 3);
      fill('M-127 -58H-61V-43H-127ZM62 -58H127V-43H62Z', '#ff5328');
      for (const a of [-96, 96]) {
        flash(a, -51, 0.9);
        if (!thumb)
          ellipse(a, -50, 92, 22, pool(HOT, '#ff391f'), 0.98);
      }
      if (!thumb) {
        ellipse(0, 6, 196, 12, night, 0.71);
        fill('M-22 -46H22V-23H-22Z', haze);
      }
    }
  }, 0, mirror);
}

function summit(pen: Pen) {
  const {
    backdrop, thumb, wisps, birds, ellipse, halo, ridge, far, plane, fill, ramp, ice, haze, mid, fillFine, night, shot, stroke,
    strokeFine, ink, place, rim, flash, x, scale, top, grove, lightX,
  } = pen;
  backdrop(false);
  if (!thumb) {
    wisps(180, HOT, -0.08);
    birds(474, 247);
    ellipse(913, 230, 490, 258, halo, 0.75);
  }
  ridge(308, 151, far, plane + 0.3);
  fill('M0 372L214 136 284 192 329 166 490 315 614 271 717 178 769 162 855 42 907 117 946 141 1027 234 1062 202 1196 350 1290 275V776H0Z', ramp(ice, far, null));
  fill('M0 372L214 136 129 305 279 206 312 194 354 221 473 334 590 287 661 236 677 252 733 188 779 167 855 42 798 178 771 184 708 309 672 279 591 359 563 354 410 508Z', ramp(HOT, haze, null));
  fill('M855 42L913 127 946 141 1035 251 976 232 896 164 947 307 881 227 883 321 830 171ZM211 141L284 192 325 174 430 315 306 232 320 279Z', mid, 0.8);
  fillFine('M855 43L794 159 732 200 673 273 738 182 764 169ZM872 109L944 144 1031 241 954 184ZM511 432L675 274 598 385 603 354ZM157 264L212 141 193 230 241 206Z', HOT, 0.89);
  if (!thumb) {
    ellipse(831, 347, 751, 143, halo, 0.69);
    wisps(418, HOT, -0.11);
    ridge(513, 91, mid, 0.44);
  }
  fill('M0 281L143 319 186 395 314 422 411 529 639 594 798 550 954 498 1115 456 1280 328V810H0Z', ramp(mid, night, null));
  if (shot === 0 || shot === 3) {
    const rope = 'M-50 27Q580 356 1340 113';
    stroke(rope, night, 5);
    strokeFine('M-50 12Q580 341 1340 98', ink, 2);
    function car(a: number, b: number, k: number) {
      place(a, b, k, () => {
        fill('M-15 -4H17V8H5V58H62L84 85V152L64 173H-64L-84 148V85L-62 58H-7V9H-15Z', night);
        fill('M-57 72H-9V119H-71V88ZM4 72H53L73 93V119H4Z', ramp(rim, LAMP, LAMP));
        strokeFine('M-77 134H81M-60 57H58M38 73V123', ice, 4);
        if (!thumb)
          flash(-29, 89, 0.62);
      }, -4);
    }
    car(x, round(27 + 658 * (x / 1350) - 572 * (x / 1350) ** 2), scale);
    if (shot === 3)
      car(659, 212, 0.58);
  }
  else {
    fill('M400 657L687 424 828 365 1059 364 1280 435V810H400Z', ink);
    if (shot === 1) {
      stroke('M898 391V165M768 413V268', ink, 7);
      fill('M899 165Q950 183 1015 157T1152 147L1093 187 1141 224Q1075 201 1011 231T899 239ZM769 271L852 264 769 309Z', top);
    }
    else {
      fill('M795 375V297A91 91 0 0 1 977 297V376Z', night);
      fill('M799 291A90 90 0 0 1 881 206L841 291Z', haze);
      stroke('M933 264L1004 181', ink, 32);
      strokeFine('M800 304H976M822 329H932', rim, 6);
    }
  }
  if (!thumb) {
    grove(732, night, 19, 166);
    flash(lightX, 321, 0.78);
  }
}

function window(pen: Pen) {
  const {
    backdrop, between, box, fill, far, fillFine, rim, thumb, ellipse, halo, strokeFine, marks, pt, disc, night, haze, ramp, ink,
    air, mid, lit, place, x, scale, shot, stroke, mirror,
  } = pen;
  backdrop(true);
  let bank = '', points = '';
  for (let i = 0; i < 21; i++) {
    const a = i * 62, b = between(295, 452);
    bank += box(a, b, 64, 552 - b);
    points += repeat(5, () => box(between(a + 5, a + 49), between(b, 488), 6, 10));
  }
  fill(bank, far);
  fillFine(points, rim, 0.86);
  if (!thumb) {
    ellipse(733, 432, 517, 132, halo, 0.54);
    strokeFine(repeat(marks + 38, () => 'M' + pt(between(465, 1238), between(-22, 510)) + 'l' + pt(-1, between(2, 16))), HOT, 2, 0.42);
    for (let i = 0; i < 9; i++)
      disc(between(552, 1210), between(307, 451), between(5, 17), i % 2 ? HOT : LAMP, 0.52);
  }
  fill('M0 -79H502V510H1280V810H0ZM1194 -77H1280V560H1194ZM714 -71H737V510H714ZM487 84H1200V105H487Z', night);
  fillFine('M477 0H502V491H477ZM1184 0H1193V498H1184Z', haze);
  fill('M367 -76H625Q556 164 675 338Q691 390 673 563L492 657Z', ramp(ink, air, mid, 'x2="1" y2=".2"'));
  fillFine('M458 -44H589Q488 159 640 406L608 598H493ZM1217 -42Q1155 221 1245 552H1297V-42Z', mid, 0.72);
  fillFine('M571 -37Q532 165 636 360L592 301ZM591 -22Q555 52 596 212L567 157Z', lit, 0.37);
  fill('M210 496H1259L1287 588H0Z', ramp(haze, mid, far));
  fill('M0 578H1280V810H0Z', night);
  if (!thumb) {
    fill('M719 497L686 578H753L736 497ZM946 499L772 578H1029L991 500Z', ink, 0.84);
    ellipse(908, 507, 233, 20, halo, 0.58);
  }
  place(x, 503, scale, () => {
    if (shot === 0) {
      fill('M-99 0Q-110 -84 -64 -154Q-48 -178 -52 -206Q-79 -231 -68 -268L-62 -311 -27 -282Q0 -289 28 -277L61 -305 58 -254Q72 -233 48 -205Q35 -187 51 -143Q88 -72 71 0Z', night);
      stroke('M35 -21Q81 14 134 13T218 54Q247 119 174 121', night, 22);
      strokeFine('M-100 -24Q-107 -94 -64 -154Q-48 -178 -52 -206Q-79 -231 -68 -268L-62 -311 -27 -282Q0 -289 28 -277', rim, 3);
      strokeFine('M48 -217L106 -234M45 -221H99M-51 -212L-97 -234', ink, 1.8);
    }
    else if (shot === 1) {
      fill('M-75 0Q-104 -140 -43 -168L-21 -192V-306H16V-191L46 -164Q88 -135 63 0Z', mid);
      fill('M-71 0Q-90 -127 -65 -141H54Q76 -100 58 0Z', ink);
      strokeFine('M-57 -149Q-24 -171 -11 -195V-296M-66 -118V-55', HOT, 6);
    }
    else if (shot === 2) {
      fill('M-83 -126H78L60 0H-60Z', ink);
      fill(repeat(9, i => {
        const u = i * PI / 8;
        return 'M0 -108q' + pt(83 * cos(u), -183 * sin(u) - 60) + ' ' + pt(172 * cos(u), -201 * sin(u)) + 'q' + pt(-42 * cos(u), 43 * sin(u)) + ' ' + pt(-172 * cos(u), 201 * sin(u));
      }), night);
    }
    else {
      stroke('M0 -311V-610M-85 -68V-236A85 85 0 0 1 85 -236V-68Z', ink, 9);
      fill('M-94 -89H94V-45H-94Z', ink);
      stroke(repeat(7, i => 'M' + pt(i * 20 - 60, -282) + 'V-66'), ink, 4);
    }
  }, 0, mirror);
  if (!thumb) {
    fill('M478 518H659V539H478ZM452 542H665V569H452ZM512 426H616L610 517H518Z', ink);
    strokeFine('M612 441C681 408 643 506 609 493', ink, 11);
    strokeFine('M512 427H616M502 539H649', lit, 3);
    strokeFine('M553 408C594 349 510 359 552 307M571 409Q592 378 562 363', rim, 4, 0.5);
  }
}

function stage(pen: Pen) {
  const {
    fill, box, ramp, top, night, thumb, halo, pool, ellipse, rim, lit, pt, span, gradient, lightX, lightY, wisps, strokeFine, dots,
    marks, between, disc, mid, ink, x, place, stroke, mirror, ice, shot, scale,
  } = pen;
  fill(box(-3, -75, 1290, 890), ramp(top, night, top));
  const pink = thumb ? halo : pool(HOT, '#f34083'), blue = thumb ? halo : pool(COLD, '#6747f4');
  ellipse(1051, 329, 516, 498, pink, 0.93);
  ellipse(582, 389, 525, 590, blue, 0.95);
  for (const [a, b, d, c] of [[567, -35, 988, COLD], [1200, -30, 751, rim], [783, -31, 1010, lit]] as const) {
    fill('M' + pt(a, b) + 'L' + pt(d - span, 536) + 'H' + round(d + span) + 'Z', gradient([[0, c, 0.97], [1, c, 0.03]], false, '', c), thumb ? 0.23 : 0.72);
    if (!thumb) {
      ellipse(a, 28, 134, 156, c === COLD ? blue : pink);
      ellipse(d, 526, span, 48, halo, 0.75);
    }
  }
  if (!thumb) {
    ellipse(lightX, lightY, 338, 293, halo, 0.69);
    wisps(352, lit, 0.04);
    strokeFine(dots(marks * 3, () => [between(138, 1248), between(116, 525), between(1, 4)]), HOT, 2, 0.7);
    for (let i = 0; i < 10; i++) {
      const a = 139 * i;
      disc(a, 449, 12, HOT);
      ellipse(a, 449, 81, 83, i % 2 ? blue : pink);
    }
  }
  fill('M0 503Q720 487 1280 503V810H0Z', ramp(mid, night, ink));
  ellipse(x, 524, 340, 59, halo, 0.73);
  if (!thumb) {
    strokeFine(repeat(15, i => 'M' + pt(500 + i * 48, 506) + 'l' + pt((i - 7) * 120, 320)), night, 3, 0.45);
    ellipse(x, 549, 195, 11, night, 0.9);
  }
  function mic(a: number, k: number) {
    place(a, 536, k, () => {
      fill('M-11 -235H10V-26L78 1H-81L-11 -26Z', night);
      stroke('M-57 -294V-250Q-58 -201 2 -201T55 -251V-307', night, 12);
      place(0, -289, 1, () => {
        fill('M-46 20V-34Q-46 -81 0 -81T46 -34V20Q46 66 0 66T-46 20Z', night);
        stroke(repeat(6, i => 'M-36 ' + (i * 14 - 45) + 'h29m15 0h28'), rim, 5);
        strokeFine('M-45 -36Q-46 -81 0 -81Q34 -78 42 -53', HOT, 4);
      }, 16 * mirror);
      strokeFine('M-8 -202V-31L-77 1M9 -185V-89', ice, 3);
    });
  }
  if (shot === 0 || shot === 2)
    mic(x, 0.98);
  if (shot === 2)
    mic(x + 173, 0.81);
  if (shot === 1 || shot === 3) {
    place(x, 531, scale, () => {
      fill(shot === 1 ? 'M-254 -251H245V-186H-254Z' : 'M-118 -198Q0 -245 118 -198V-148H-118Z', night);
      stroke('M-99 0L79 -193M101 0L-79 -193', night, 17);
      if (shot === 1)
        stroke(repeat(30, i => 'M' + pt(i * 16 - 243, -245) + 'v29'), HOT, 12);
      else
        stroke('M-83 -62H83', ink, 11);
    });
  }
  strokeFine('M916 339C756 382 965 571 648 548S170 623 1242 680', night, 7);
  fill('M0 483H253L382 677 492 731 1300 700V810H0Z', night);
}

function snow(pen: Pen) {
  const {
    fill, box, sky, stars, gradient, top, lit, ice, stroke, thumb, ellipse, halo, disc, pool, lightX, lightY, tilt, strokeFine,
    between, pt, ridge, far, grove, mid, ramp, place, x, scale, shot, ink, night, fillFine, mirror, pine, dots,
  } = pen;
  fill(box(-3, -77, 1290, 905), sky);
  stars(152, 369);
  const arc = 'M-110 163C428 -158 487 422 918 102Q1164 -89 1360 -40';
  fill(arc + 'V-90H-110Z', gradient([[0, top, 0], [0.57, lit, 0.18], [1, lit, 0.9]], false, '', ice), 0.87);
  stroke(arc, lit, 6, 0.8);
  if (thumb) {
    ellipse(942, 150, 475, 138, halo, 0.62, -22);
    disc(531, 224, 38, HOT);
    ellipse(901, 402, 156, 57, halo, 0.54);
  }
  if (!thumb) {
    const green = pool(HOT, '#22ffc5');
    ellipse(lightX, lightY - 44, 561, 174, green, 0.88, -22 + tilt);
    ellipse(470, 132, 462, 126, green, 0.56, 14);
    strokeFine(repeat(96, i => {
      const a = 11 * i, h = 185 + 68 * sin((a - 385) / 130), q = between(21, 161);
      return 'M' + pt(a, h) + 'l' + pt(31, -q);
    }), lit, 5, 0.11);
    fill('M153 -79Q496 352 893 171Q646 371 153 -79Z', COLD, 0.32);
    disc(531, 224, 39, HOT);
    ellipse(531, 224, 146, 146, halo, 0.64);
  }
  ridge(337, 130, far);
  if (!thumb) {
    grove(456, mid, 21, 136);
    ellipse(808, 409, 544, 134, halo, 0.69);
  }
  fill('M0 533Q577 297 1280 479V810H0Z', ramp(ice, mid, ice));
  place(x, 448, scale, () => {
    if (shot === 1)
      fill('M-72 -57V-199L-35 -335 3 -199V-54Z', ink);
    if (shot === 2)
      fill('M74 -74V-136L159 -201 258 -126V-12H74Z', mid);
    if (shot === 3) {
      fill('M-154 1L10 -251 168 0Z', night);
      fill('M-90 -26L11 -194 95 -27Z', LAMP);
      stroke('M-155 1L10 -255 172 3', COLD, 15);
    }
    else {
      fill('M-158 -8V-99L-44 -195 142 -155 174 -83V-14Z', night);
      fill('M-43 -174L31 -99 34 -9 -154 -5 -154 -93Z', mid);
      fill('M-188 -92L-50 -203 126 -174 193 -83 43 -91 -51 -176 -172 -81Z', COLD);
      fill('M56 -169V-226H86V-159Z', ink);
      fillFine('M63 -228C-5 -281 153 -302 69 -362Q198 -309 63 -228Z', HOT, 0.41);
      fill('M-117 -85H-72V-34H-117ZM-34 -85H3V-22H-34ZM66 -68H111V-34H66Z', LAMP);
      strokeFine('M-94 -87V-34M-119 -63H-73M86 -70V-28', ink, 4);
    }
    if (!thumb) {
      const fire = pool(HOT, '#ff8c27');
      ellipse(-87, -58, 103, 86, fire);
      ellipse(89, -54, 90, 73, fire);
      ellipse(-21, 0, 191, 30, fire, 0.72);
    }
  }, 0, mirror);
  fill('M0 492Q423 547 811 449Q953 426 1290 460V810H0Z', ramp(ice, mid, null));
  fill('M0 512C658 623 586 427 1113 521Q911 469 841 484C324 574 140 465 0 468Z', HOT, 0.59);
  if (!thumb) {
    fill('M912 452Q761 479 851 513T495 796H122Q963 524 829 506T912 452Z', mid, 0.76);
    strokeFine(repeat(17, i => 'M' + pt(866 + sin(i * 0.76) * 22 - 1.3 * i * i, 468 + i ** 2) + 'l' + pt(-6 - i, -1 - i * 0.45)), ink, 6, 0.61);
  }
  fill(pine(201, 576, 571) + pine(425, 511, 286) + pine(1187, 465, 364) + pine(1304, 580, 456), ink);
  if (!thumb) {
    fill(pine(52, 648, 490, true) + pine(317, 560, 370, true) + pine(606, 454, 164, true), mid);
    fill('M-10 487Q357 481 583 702Q962 720 1290 554V810H-10Z', ramp(far, night, ink));
    strokeFine('M0 495Q211 491 405 597', ice, 4, 0.61);
    strokeFine(dots(134, () => [between(0, 1280), between(0, 713), between(1, 5)]), HOT, 3, 0.92);
  }
}

function deep(pen: Pen) {
  const {
    gradient, lit, air, top, night, fill, box, ellipse, lightX, halo, power, thumb, strokeFine, dots, between, marks, lightY, place,
    ramp, mid, far, ink, ice, pt, disc, fillFine, tilt, mirror, shot, x, scale, stroke, rim, flash,
  } = pen;
  const sea = gradient([[0, lit], [0.21, air], [0.63, top], [1, night]], false, '', null);
  fill(box(-4, -74, 1290, 903), sea);
  ellipse(lightX, 54, 583, 429, halo, power);
  if (!thumb) {
    ellipse(677, 53, 692, 93, halo, 0.76);
    strokeFine(dots(140, () => [between(4, 1238), between(-24, 85), between(5, 95)]), HOT, 3, 0.38);
  }
  fill('M744 -57L82 612 415 534ZM970 -59L461 754 792 501ZM1140 -50L1024 516 1131 254ZM603 -60L97 245 354 173Z', gradient([[0, HOT, 0.61], [0.66, lit, 0.03], [1, lit, 0]], false, '', lit), thumb ? 0.25 : 0.81);
  if (!thumb) {
    fill('M825 -70L472 410 711 202ZM1058 -66L755 444 866 500ZM1257 -13L893 773 1104 583Z', HOT, 0.12);
    strokeFine(dots(marks * 3, () => [between(183, 1282), between(86, 713), 2]), HOT, 2, 0.6);
    ellipse(lightX, lightY, 423, 295, halo, 0.37);
  }
  function whale(a: number, b: number, k: number) {
    place(a, b, k, () => {
      fill('M248 -61Q255 -34 212 -3Q146 39 25 31Q-58 31 -132 -4Q-235 -48 -301 -124Q-342 -113 -414 -153Q-337 -159 -306 -145Q-295 -185 -237 -203Q-272 -170 -285 -129C-195 -42 -95 -62 -48 -74Q28 -107 136 -98Q243 -95 248 -61Z', ramp(mid, night, night));
      fill('M248 -60Q212 0 66 -6Q-13 -5 -70 -17Q95 73 212 -3Q253 -38 248 -60Z', ramp(air, mid, far));
      fill('M39 -36Q-9 -31 -139 123Q-16 88 65 -14Z', ink);
      strokeFine('M-283 -129C-195 -42 -95 -62 -48 -74Q28 -107 136 -98Q243 -95 248 -61M-413 -153Q-337 -159 -306 -145Q-295 -185 -237 -203', ice, 4);
      strokeFine(repeat(6, i => 'M' + pt(88 + i * 14, -3) + 'q35 10 ' + pt(99 - i * 11, 1 - i * 2)), ink, 2, 0.7);
      if (!thumb) {
        disc(121, -30, 3, COLD);
        fillFine('M-52 -73Q-31 -82 -82 -115Q-31 -110 -4 -85Z', mid);
      }
    }, -6 + tilt, mirror);
  }
  if (shot === 0 || shot === 3) {
    whale(x, 317, scale);
    if (shot === 3)
      whale(x - 125, 410, 0.39);
  }
  if (shot === 1)
    place(x, 294, 1, () => {
      fill('M-285 -119Q-166 -112 -79 -62Q-39 -68 -28 -51L-35 -92 -4 -76 23 -88 30 -52Q89 -82 146 -109L293 -194Q214 -31 87 9L18 72 -49 41Q-197 3 -285 -119Z', ramp(mid, night, ink));
      stroke('M13 22Q39 145 -128 238', ink, 6);
      strokeFine('M-285 -119Q-165 -112 -73 -57M27 -49Q104 -76 293 -194', ice, 4);
    }, tilt, mirror);
  if (shot === 2)
    place(x, lightY + 34, 0.95, () => {
      fill('M-142 6C-143 -203 130 -203 144 4Q122 41 60 6Q10 37 -39 7Q-112 39 -142 6Z', ramp(HOT, air, lit));
      stroke(repeat(thumb ? 4 : 13, i => 'M' + pt(-85 + i * (thumb ? 50 : 13), -14) + 'q-78 60 -27 122t-48 ' + between(98, 231)), rim, 4, 0.79);
      flash(-32, -126, 1.38);
    }, 17, mirror);
  if (!thumb)
    fillFine(repeat(19, i => 'M' + pt(227 + i * 17, 332 + i * 5 + between(-36, 36)) + 'l8 4q9 -9 24 -3q-12 11 -23 6l-10 5Z'), mid, 0.8);
  fill('M0 310L89 361 155 503 252 479 440 611 787 647 1034 555 1090 561 1187 406 1290 382V810H0Z', ramp(mid, night, ink));
  if (!thumb)
    for (const v of [1, -1])
      strokeFine(repeat(16, () => {
        const h = between(112, 370);
        return 'M' + pt(v === 1 ? between(0, 346) : between(1099, 1280), 725) + 'q-68 -70 1 -' + round(h * 0.5) + 't-12 -' + round(0.5 * h);
      }), night, 11, 0.95);
}

function squall(pen: Pen) {
  const {
    backdrop, gradient, night, top, far, fill, fillFine, thumb, wisps, mid, ellipse, halo, ink, strokeFine, pt, between, tilt, ice,
    lightX, weather, stroke, flash, ridge, place, x, scale, shot, ramp, haze, rim, air, mirror, dots,
  } = pen;
  backdrop(false);
  const clouds = gradient([[0, night], [0.7, top], [1, far]], false, '', top);
  fill('M-10 -78H1290V129Q1192 147 1077 91Q1039 168 921 116Q874 174 783 131Q710 285 602 240Q527 335 343 271Q158 394 -10 312Z', clouds);
  fillFine('M0 185Q84 258 186 194T409 201Q525 251 638 151Q767 169 813 48Q607 139 489 45Q327 165 224 84T-10 35Z', night, 0.62);
  if (!thumb) {
    wisps(219, mid, -0.1);
    ellipse(814, 312, 506, 170, halo, 0.78);
    fillFine('M0 258L593 198 325 487 -12 542ZM1283 80L1082 139 1001 416 1280 399Z', ink, 0.39);
    strokeFine(repeat(127, () => 'M' + pt(between(20, 1400), between(-78, 661)) + 'l' + pt(tilt * 3, 57)), ice, 1.5, 0.41);
  }
  const d = 'M' + pt(lightX - 90, 82) + 'l-51 81 14 -3 -40 72 28 -9 -47 61 8 -1 -80 116';
  if (weather >= 2) {
    stroke(d, COLD, 13, 0.19);
    stroke(d, HOT, 4);
    strokeFine('M' + pt(lightX - 165, 225) + 'l-58 26 -18 28 -47 23M' + pt(lightX - 122, 148) + 'l39 68 39 18 6 26', HOT, 2);
    flash(lightX - 142, 172, 1.26);
  }
  ridge(430, 58, mid);
  place(x, 459, scale, () => {
    fill('M-178 -46Q-29 -26 163 -58L111 1H-128Z', night);
    stroke('M-17 -28V-302M-16 -276L158 -54M-18 -259L-159 -44', ink, 4);
    if (shot === 2) {
      fill('M-110 -50V-110H-70V-148H6V-119H80V-31Z', night);
      fill('M-60 -139H-9V-121H-60Z', LAMP);
      flash(-8, -119, 0.87);
    }
    else {
      fill('M-8 -285Q92 -189 132 -86L-6 -61Z', ramp(HOT, haze, rim));
      fill('M-24 -252L-26 -66 -159 -79Q-67 -144 -24 -252Z', shot === 3 ? air : mid);
      strokeFine('M-3 -96L115 -111M-11 -158L74 -169', far, 2);
      if (shot === 1)
        fill('M-123 -260L-124 -80 -248 -101Z', ink);
    }
    stroke('M-167 -47Q0 -27 164 -60', rim, 3);
  }, -9 - 2 * shot, mirror);
  fill('M0 426Q190 485 303 442T565 470T853 451T1132 426L1280 397V820H0Z', ramp(far, night, ink));
  fill('M0 467Q192 591 432 510T811 524Q1172 614 1289 422V810H0Z', ramp(mid, night, ink));
  if (!thumb) {
    strokeFine('M333 551Q535 419 752 512Q1024 623 1237 476M554 475Q627 464 723 501M884 474Q1062 419 1191 437', ice, 5, 0.85);
    strokeFine(repeat(85, () => 'M' + pt(between(-90, 1240), between(444, 719)) + 'q52 -15 93 -13'), ice, 2, 0.35);
    strokeFine(dots(86, () => [between(888, 1216), between(413, 512), between(1, 6)]), HOT, 3, 0.7);
  }
}

function street(pen: Pen) {
  const {
    backdrop, thumb, birds, ridge, mid, wisps, fill, ramp, air, night, haze, far, lit, ellipse, halo, place, ink, strokeFine, rim,
    flash, mirror, shot, box, stroke, pine, dots, between,
  } = pen;
  backdrop();
  if (!thumb) {
    birds(481, 157);
    ridge(412, 88, mid, 0.55);
    wisps(220, HOT, -0.04);
  }
  fill('M0 394L103 306 236 401 311 354 410 420 532 335 637 396 711 378 843 395 1280 286V810H0Z', mid);
  fill('M0 513L550 463 1280 513V810H0Z', ramp(air, night, mid));
  fill('M539 471L1310 604V811H535L469 493Z', ramp(haze, mid, far));
  if (!thumb) {
    fill('M525 474L184 721 297 710Z', lit, 0.77);
    fill('M934 549L565 755 1033 670 1086 557Z', LAMP, 0.45);
    ellipse(913, 571, 256, 52, halo, 0.55);
  }
  const house = (a: number, b: number, k: number) => place(a, b, k, () => {
    fill('M-225 0V-143H-244L-82 -283 34 -206H179L239 -118H198V3Z', ink);
    fill('M-208 -23V-149L-82 -254 34 -153V-24Z', mid);
    fill('M-111 -202H-58V-150H-111ZM-174 -119H-118V-63H-174ZM-25 -100H10V-29H-25ZM83 -103H159V-58H83Z', LAMP);
    if (!thumb) {
      strokeFine('M-83 -210V-146M-115 -178H-52M-148 -126V-61M-180 -91H-116M109 -110V-56M134 -110V-56', ink, 6);
      strokeFine('M-249 -140L-83 -283 44 -196H194L240 -121M-225 -144H37M-234 -31H33', rim, 4);
      ellipse(-79, -179, 88, 75, halo, 0.73);
      flash(-12, -65, 0.68);
      fill('M-235 -141H38L54 -119H-242ZM-211 -132H-197V-19H-211ZM14 -132H22V-16H14Z', night);
    }
  }, 0, mirror);
  if (!thumb)
    house(327, 476, 0.54);
  if (shot === 1)
    fill(box(810, 194, 35, 129) + box(958, 230, 34, 99), ink);
  if (shot === 2) {
    fill('M817 130L941 77 1065 130 1040 246 845 246Z', mid);
    stroke('M850 245V428M1031 245V412M853 245L1032 423M1032 245L854 420', ink, 11);
  }
  if (shot === 3)
    stroke('M918 360V104M863 123H994M865 153H971M932 92V179', ink, 5);
  house(952, 512, shot === 2 ? 0.73 : 0.98);
  stroke('M622 513V48M547 91H706M0 68Q210 259 622 74Q937 221 1310 67', night, 10);
  strokeFine('M0 112Q234 293 622 91Q961 264 1300 93M3 192Q321 322 625 109Q912 287 1298 140M622 145Q680 127 726 149', night, 3);
  if (!thumb) {
    flash(722, 153, 0.98);
    fill('M590 488H655V501H590ZM600 223H645V304H600Z', ink);
    fill(pine(1204, 528, 455) + pine(31, 567, 364), night);
  }
  if (!thumb) {
    fill('M0 520L385 490 562 506 272 606ZM1290 622L1034 528 917 545 1123 622Z', ink, 0.62);
    strokeFine(dots(67, () => [between(0, 1280), between(520, 724), between(5, 88)]), lit, 2, 0.26);
    ellipse(804, 583, 193, 92, halo, 0.4);
  }
  fill('M0 501L191 474 386 520 0 717ZM1290 701L1280 433 1072 519 733 507Z', night);
}

function front(pen: Pen) {
  const {
    backdrop, thumb, ridge, far, ellipse, halo, wisps, top, fill, ramp, ink, air, mid, strokeFine, pt, between, rim, place, night,
    stroke, mirror, shot, x, lightY, scale, dots, flash,
  } = pen;
  backdrop();
  if (!thumb) {
    ridge(453, 77, far, 0.78);
    for (let k = 0; k < 4; k++)
      ellipse(173 + 372 * k, 408, 251, 117, halo, 0.68);
    wisps(361, top, -0.05);
  }
  fill('M0 58Q128 9 197 139Q403 136 414 224Q553 266 562 376L755 473H0ZM1290 94Q1119 129 1220 226Q1064 211 1114 357L990 481H1290Z', ramp(ink, air, mid), 0.78);
  ridge(474, 70, mid);
  if (!thumb) {
    ellipse(868, 458, 755, 185, halo, 0.74);
    strokeFine(repeat(12, () => 'M' + pt(between(130, 1220), between(342, 469)) + 'l222 -119'), rim, 2, 0.61);
  }
  function planeAt(a: number, b: number, k: number, r: number) {
    place(a, b, k, () => {
      fill('M-217 -57L-197 -61 -157 -17 -80 -14 -71 -39 -48 -39 -33 -21 112 -24 117 15Q74 23 -31 17L-215 -2Z', night);
      fill('M-128 -84L202 -71 217 -54 -106 -64ZM-147 27L154 24 180 40 -108 52Z', ink);
      stroke('M-80 -66L-68 34M176 -54L150 34M-36 -66L-29 34M43 -69L40 32M126 -79V54', ink, 6);
      strokeFine('M-129 -84L201 -71M-142 27L154 24M-217 -57L-196 -61 -157 -16 -82 -14M-31 -21H113', rim, 3);
      if (!thumb)
        ellipse(127, -12, 8, 73, HOT, 0.22);
    }, r, mirror);
  }
  if (shot === 2) {
    ellipse(x, lightY, 171, 103, ramp(far, ink, ink));
    fill('M' + pt(x - 44, lightY + 94) + 'h88l-16 43h-56Z', night);
    stroke('M' + pt(x - 172, lightY) + 'h344', rim, 3);
  }
  else {
    planeAt(x, lightY + 31, scale * 0.92, shot === 3 ? 21 : -15);
    if (shot === 1 || shot === 3)
      planeAt(603, 207, 0.44, -8);
    if (shot === 1)
      planeAt(470, 273, 0.28, -8);
  }
  fill('M0 439L169 423 245 486 378 471 603 554 817 501 929 532 1170 407 1290 437V810H0Z', ink);
  if (!thumb) {
    fill('M0 269L116 242 147 256 139 324 216 365 243 434 341 479 319 623H0ZM1129 534L1176 238 1203 286 1204 330 1290 224 1277 268 1216 381 1217 446 1290 397 1290 612Z', night);
    strokeFine('M165 376Q492 693 874 497T1383 369M23 484Q498 679 894 521T1354 394', ink, 5);
    strokeFine('M397 637L320 384M882 631L917 442M995 565L974 369', night, 17);
    strokeFine(dots(63, () => [between(21, 1201), between(353, 710), between(1, 7)]), LAMP, 3, 0.88);
    flash(554, 515, 1.02);
  }
}

function prism(pen: Pen) {
  const {
    gradient, thumb, halo, pool, fill, box, ramp, top, night, ellipse, x, lightY, stars, marks, air, ink, lit, disc, shot, stroke,
    rim, strokeFine, pt, flash, lightX,
  } = pen;
  const blue = gradient([[0, '#ecfffa'], [0.33, '#27cbe9', 0.6], [1, '#27cbe9', 0]], true), gold = thumb ? halo : pool('#fffcd6', '#ff5638');
  fill(box(-2, -73, 1290, 895), ramp(top, night, night));
  ellipse(620, 373, 794, 258, blue, 0.7, -24);
  ellipse(x + 95, lightY + 40, 573, 397, gold, 0.83);
  if (!thumb) {
    stars(marks * 2, 710);
    ellipse(828, 413, 624, 154, gold, 0.9, -31);
    ellipse(483, 470, 676, 53, blue, 0.78, -31);
  }
  const oil = gradient([[0, COLD], [0.22, air], [0.46, ink], [0.69, '#ee5063'], [0.91, lit], [1, HOT]], false, 'x2=".83" y2=".71"', null);
  const lens = gradient([[0, night], [0.58, top], [0.85, air], [1, HOT]], true, 'cx=".75" cy=".72" r=".79"', ink);
  const ring = (a: number, b: number, k: number) => {
    disc(a, b, k, oil);
    disc(a, b, k * 0.85, lens);
    if (!thumb) {
      disc(a + 6, b + 7, k * 0.79, night);
      for (const r of [0.77, 0.86, 0.91, 0.98, 1.04, 1.1])
        disc(a, b, r * k, oil, 0.099);
      ellipse(a + k * 0.7, b + k * 0.7, 213, 111, gold, 0.94, -37);
      ellipse(a - k * 0.69, b - k * 0.7, 201, 129, blue, 0.84, -37);
    }
  };
  if (shot < 2) {
    ring(x, 312, shot ? 161 : 254);
    if (shot)
      ring(x - 251, 359, 118);
  }
  else if (shot === 2) {
    fill('M181 528Q622 67 1003 92C1301 118 1052 493 633 564Q947 408 908 241Q831 151 181 528Z', oil);
    fill('M135 689Q875 316 967 133C1106 430 627 532 135 689Z', air, 0.5);
  }
  else {
    fill('M628 520L907 79 1191 520Z', oil);
    fill('M658 501L906 114 860 454 1166 501Z', night);
    fill('M862 457L907 115 988 365 1266 295Z', COLD, 0.53);
  }
  const curve = 'M-20 615C316 355 689 557 1350 53';
  stroke(curve, rim, 4, 0.94);
  if (!thumb) {
    strokeFine(repeat(32, i => 'M' + pt(-40, 619 + 6 * i) + 'C291 350 699 ' + round(557 - i * 5) + ' 1350 ' + round(59 + i * 6)), COLD, 2, 0.18);
    strokeFine(repeat(24, i => 'M' + pt(449, 799 - i * 3) + 'Q1334 596 1360 ' + round(42 - i * 17)), lit, 3, 0.31);
    ellipse(779, 381, 844, 33, blue, 0.87, -18);
  }
  flash(lightX, lightY, 1.65, blue);
  flash(x + 138, 467, 1.2, gold);
}

function keep(pen: Pen) {
  const {
    backdrop, fill, ramp, haze, air, fillFine, far, thumb, ellipse, lightX, halo, wisps, birds, place, scale, ink, mid, pt, shot,
    night, rim, strokeFine, between, flash, mirror,
  } = pen;
  backdrop();
  const cloud = 'M-5 306Q23 189 127 248Q235 148 331 264Q439 249 477 338Q566 311 618 395Q725 378 783 455Q990 428 1129 336Q1153 234 1288 258V810H-5Z';
  fill(cloud, ramp(haze, air, haze));
  fillFine('M0 458Q79 268 199 326Q278 273 365 368Q517 379 567 463Q669 441 790 562Q999 483 1071 510Q1140 364 1290 368V810H0Z', ramp(air, far, far));
  if (!thumb) {
    ellipse(lightX, 423, 586, 124, halo, 0.81);
    wisps(372, HOT, -0.08);
    birds(600, 253);
    fill('M284 338L401 322 359 366 340 432 323 375ZM1115 281L1218 263 1189 295 1167 338Z', far);
    fill('M302 334V260L317 218 334 260V310L361 291 378 318V334ZM1149 279V226L1168 181 1183 231V269Z', far);
  }
  place(911, 397, scale, () => {
    fill('M-242 -25L-185 -44 -87 -31 -27 -48 86 -35 151 -50 249 -31 216 -1 143 15 109 55 75 61 55 149 22 104 -5 194 -49 90 -86 72 -111 32 -150 46 -183 8Z', ramp(ink, far, ink));
    fillFine('M-225 -28L-127 -18 -119 14 -157 4 -142 32ZM-54 4H29L-5 157ZM74 25L152 0 86 55Z', air, 0.76);
    if (!thumb)
      fill('M-542 -58L-430 -60 -459 -29 -471 5 -505 -22Z', mid);
    fill('M-185 -21V-108H-107V-150H-36V-195H37V-128H110V-90H183V-20Z', ink);
    const spire = (a: number, k: number, y: number) => 'M' + pt(a - k, y) + 'v-' + round(k * 2.5) + 'h-' + round(k * 0.46) + 'l' + pt(1.46 * k, -k * 2.55) + ' ' + pt(1.46 * k, k * 2.55) + 'H' + round(a + k) + 'V' + y + 'Z';
    fill(spire(-149, 23, -64) + spire(-83, 22, -71) + spire(9, shot === 2 ? 14 : 32, -96) + spire(103, 27, -72) + spire(161, 19, -44), night);
    if (shot === 2)
      fill('M-62 -28V-75A57 57 0 0 1 52 -75V-28Z', haze);
    if (shot === 3)
      fill('M-155 -145Q0 -184 13 -229Q79 -178 166 -157L128 -127H-111ZM-131 -92Q0 -135 19 -178Q96 -116 198 -109L118 -81Z', night);
    if (shot !== 2)
      fill('M-31 -25V-70A31 31 0 0 1 31 -70V-25Z', rim);
    if (!thumb) {
      strokeFine(repeat(26, () => 'M' + pt(between(-150, 150), between(-95, -43)) + 'v' + between(4, 14)), LAMP, 4);
      strokeFine('M9 -256V-286M-149 -179V-214M103 -207V-238', night, 3);
      fill('M9 -286L69 -273 9 -264ZM-149 -214L-111 -201 -149 -196ZM103 -238L146 -231 103 -224Z', LAMP);
      flash(0, -46, 0.96);
      strokeFine('M-146 4Q-267 178 -475 -40M-152 -16Q-276 158 -476 -44', ink, 3);
    }
  }, 0, mirror);
  fill('M-10 479Q84 387 210 500Q370 444 446 584Q610 499 719 628Q936 573 1091 602Q1147 498 1300 440V810H-10Z', ramp(mid, night, ink));
}

function fair(pen: Pen) {
  const {
    backdrop, thumb, ellipse, halo, birds, ridge, mid, place, fill, ink, rim, stroke, strokeFine, dots, shot, x, pt, box, disc,
    flash, between, night, air, hot,
  } = pen;
  backdrop(false);
  if (!thumb) {
    ellipse(500, 341, 556, 198, halo, 0.7);
    birds(440, 225);
    ridge(476, 66, mid);
  }
  const tent = (a: number, b: number, k: number) => place(a, b, k, () => {
    fill('M-198 0V-90H-228Q-43 -140 0 -279Q42 -140 228 -90H198V0Z', ink);
    fill('M0 -279Q-42 -129 -144 -87H-63ZM0 -279Q42 -129 144 -87H63ZM-51 0L0 -105 48 0Z', rim);
    stroke('M0 -262V-327L81 -311 0 -297', ink, 6);
    strokeFine(dots(21, i => [i * 20 - 199, -85, 4]), HOT, 5);
  });
  if (shot === 1)
    tent(x, 491, 1.13);
  if (shot === 2) {
    const d = 'M-30 421C511 722 669 -150 988 218S1212 302 1300 343';
    stroke(d, ink, 22);
    stroke(d, rim, 4);
    strokeFine(repeat(19, i => {
      const t = 0.38 + i * 0.032, u = 1 - t;
      return 'M' + pt(-30 * u ** 3 + 1533 * t * u * u + 2007 * t * t * u + 988 * t ** 3, 512) + 'V' + round(421 * u ** 3 + 2166 * t * u * u - 450 * t * t * u + 218 * t ** 3);
    }), ink, 7);
    tent(647, 515, 0.52);
  }
  if (shot === 0 || shot === 3) {
    place(x, shot ? 319 : 266, shot ? 0.67 : 0.97, () => {
      const rad = 196, N = thumb ? 12 : 20;
      stroke('M-127 251L0 0 124 252M-68 149H67', ink, 15);
      let spokes = '', cars = '', lights = '';
      for (let i = 0; i < N; i++) {
        const q = i * 2 * PI / N, a = rad * cos(q), b = rad * sin(q);
        spokes += 'M0 0L' + pt(a, b);
        cars += 'M' + pt(a - 18, b + 5) + 'h36l-5 26h-26Z';
        lights += box(a - 9, b + 9, 18, 9);
      }
      stroke(spokes, ink, 3);
      stroke('M-196 0a196 196 0 1 0 392 0a196 196 0 1 0 -392 0', ink, 13);
      fill(cars, ink);
      fill(lights, HOT);
      disc(0, 0, 27, ink);
      flash(0, 0, 0.9);
      if (!thumb) {
        strokeFine(dots(120, i => [188 * cos(i * PI / 60), 188 * sin(i * PI / 60), 4]), HOT, 5);
        disc(0, 0, 6, HOT);
      }
    });
    if (shot === 3)
      tent(675, 532, 0.84);
  }
  fill('M0 422L203 411 314 469 452 436 491 451 587 341 687 459 893 472 1151 431 1210 381 1290 405V810H0Z', ink);
  if (!thumb) {
    strokeFine(dots(72, () => [between(55, 1260), between(459, 507), between(4, 14)]), LAMP, 5);
    ellipse(494, 467, 429, 128, halo, 0.57);
    ellipse(1066, 496, 311, 114, halo, 0.56);
    fill('M0 31L133 121 170 181 264 282 194 284V647H0ZM1192 372L1280 238V666H1185Z', night);
    fill('M0 24L134 119 264 282H192ZM30 108L155 282H72Z', air);
  }
  stroke('M-20 92Q569 461 1310 -40', night, 6);
  fill(repeat(thumb ? 12 : 25, i => {
    const t = i / (thumb ? 12 : 25);
    return box(-20 + 1178 * t + 152 * t * t, 93 + 738 * t - 870 * t * t, 11, 14);
  }), HOT);
  if (!thumb)
    for (let i = 2; i <= 11; i++) {
      const t = i / 12;
      ellipse(-20 + 1178 * t + 152 * t * t, 104 + 738 * t - 870 * t * t, 52, 57, hot);
    }
}

export const SUBJECTS: Record<SceneFamily, (pen: Pen) => void> = { orbit, city, beacon, wood, road, summit, window, stage, snow, deep, squall, street, front, prism, keep, fair };
