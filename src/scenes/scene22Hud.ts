import { clamp01, evaluateSongState } from '../engine/songMap';

/**
 * Shared 2D Broadcast Graphics Package for Scene 22 ("The Commercial").
 * Drawn both onto the live 4:3 overlay canvas in App.tsx AND onto every
 * exported frame in videoExporter.ts so live and rendered footage match 1:1.
 *
 * Strictly uses "LOTTY" (never "THE LOTTY").
 */
export function drawScene22BroadcastHud(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  timeSec: number,
): void {
  ctx.save();
  ctx.clearRect(0, 0, w, h);

  const s = evaluateSongState(timeSec);
  const scale = Math.min(w / 960, h / 720); // reference 720p 4:3, fits safely inside 16:9 8K too
  const px = (v: number) => v * scale;

  const isOutroQuiet = timeSec >= 206;
  const isClimax = timeSec >= 72.7 && timeSec < 84.5;
  const pulse = 1 + s.beatPulse * 0.045 + s.climaxFactor * 0.04;

  // ---- TOP CORNER BUGS (AS SEEN ON TV + 2:47 AM + RESETTING COUNTDOWN)
  const topBarH = px(38);
  ctx.fillStyle = 'rgba(10, 10, 14, 0.92)';
  ctx.fillRect(0, 0, w, topBarH);
  ctx.fillStyle = '#a8101c';
  ctx.fillRect(0, topBarH - px(2), w, px(2));

  // AS SEEN ON TV crimson/gold bug
  ctx.fillStyle = '#a8101c';
  ctx.fillRect(px(16), px(7), px(124), px(22));
  ctx.fillStyle = '#ffe875';
  ctx.font = `900 ${px(12)}px sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText('AS SEEN ON TV', px(78), px(18));

  // 5 Gold Stars + OVER 1 MILLION SOLD
  if (!isOutroQuiet) {
    ctx.fillStyle = '#ffd23f';
    ctx.font = `900 ${px(13)}px sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('★★★★★', px(152), px(18));
    ctx.fillStyle = '#e5e7eb';
    ctx.font = `800 ${px(11)}px sans-serif`;
    ctx.fillText('OVER 1 MILLION SOLD', px(228), px(18));
  } else {
    ctx.fillStyle = '#ffe135';
    ctx.font = `900 ${px(13)}px sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('LOTTY™', px(152), px(18));
  }

  // Countdown timer resetting when it hits zero + 2:47 AM
  const cycleSec = 600 - (Math.floor(timeSec * 8) % 601); // fast infomercial 10:00 countdown that resets at 00:00
  const mins = Math.floor(cycleSec / 60);
  const secs = cycleSec % 60;
  const timerStr = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;

  ctx.textAlign = 'right';
  ctx.fillStyle = '#ff6b4a';
  ctx.font = `800 ${px(11)}px monospace`;
  ctx.fillText(`CALL IN NEXT ${timerStr}`, w - px(102), px(18));

  ctx.fillStyle = '#ffe135';
  ctx.font = `900 ${px(13)}px monospace`;
  ctx.fillText('2:47 AM', w - px(18), px(18));

  // ---- TIMED UPPER-LEFT CHEESY CALLOUTS (avoid center face!)
  const drawSlamCard = (
    x: number,
    y: number,
    bg: string,
    border: string,
    title: string,
    sub: string,
    titleCol = '#ffffff',
    subCol = '#ffe135',
    enterT = 0,
  ) => {
    const dt = Math.max(0, timeSec - enterT);
    const pop = dt < 0.25 ? 0.85 + Math.sin((dt / 0.25) * Math.PI * 0.65) * 0.2 : 1;
    ctx.save();
    ctx.translate(px(x), px(y));
    ctx.scale(pop, pop);
    const cardW = px(300);
    const cardH = sub ? px(66) : px(44);
    ctx.fillStyle = '#000000';
    ctx.fillRect(px(5), px(5), cardW, cardH);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cardW, cardH);
    ctx.strokeStyle = border;
    ctx.lineWidth = px(3);
    ctx.strokeRect(0, 0, cardW, cardH);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = titleCol;
    ctx.font = `900 ${px(18)}px sans-serif`;
    ctx.fillText(title, px(12), px(10));
    if (sub) {
      ctx.fillStyle = subCol;
      ctx.font = `800 ${px(12)}px sans-serif`;
      ctx.fillText(sub, px(12), px(36));
    }
    ctx.restore();
  };

  if (timeSec < 7.5) {
    drawSlamCard(20, 54, '#7a0a14', '#d4a020', 'LOTTY™', 'LIMITED LATE NIGHT TELEVISION OFFER', '#ffe135', '#f3f4f6', 0);
  } else if (timeSec < 19.5) {
    drawSlamCard(20, 54, '#a8101c', '#ffe135', 'HE SINGS. HE DANCES.', 'HE STARES AT YOU.', '#ffe875', '#141418', 7.5);
  } else if (timeSec < 35) {
    drawSlamCard(20, 54, '#181a20', '#c81824', "BUT WAIT, THERE'S MORE!", 'ORDER NOW: SECOND LOTTY FREE*', '#ffe135', '#e5e7eb', 19.5);
  } else if (timeSec < 44) {
    drawSlamCard(20, 54, '#14161c', '#a8101c', 'IN THE LIVING ROOM!', 'FAMILY DELIGHTED · DOES NOT MOVE', '#ffe135', '#d1d5db', 35);
  } else if (timeSec < 53) {
    drawSlamCard(20, 54, '#a8101c', '#101014', 'IN THE KITCHEN!', 'NEXT TO YOUR FRIDGE · NO ASSEMBLY', '#ffe875', '#101014', 44);
  } else if (timeSec < 62) {
    // BEFORE / AFTER split top badges
    ctx.fillStyle = 'rgba(18, 18, 22, 0.94)';
    ctx.fillRect(px(20), px(54), px(136), px(36));
    ctx.strokeStyle = '#9ca3af';
    ctx.lineWidth = px(2);
    ctx.strokeRect(px(20), px(54), px(136), px(36));
    ctx.fillStyle = '#e5e7eb';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${px(15)}px sans-serif`;
    ctx.fillText('BEFORE', px(88), px(72));

    ctx.fillStyle = '#a8101c';
    ctx.fillRect(w - px(188), px(54), px(168), px(36));
    ctx.strokeStyle = '#ffe135';
    ctx.strokeRect(w - px(188), px(54), px(168), px(36));
    ctx.fillStyle = '#ffe875';
    ctx.fillText('AFTER · LOTTY!', w - px(104), px(72));
  } else if (timeSec < 72.7) {
    drawSlamCard(20, 54, '#7a0a14', '#ffe135', 'OPERATORS STANDING BY', 'LIMIT 5 PER HOUSEHOLD · ACT NOW', '#ffe875', '#f3f4f6', 62);
  } else if (isClimax) {
    drawSlamCard(20, 54, '#ffe135', '#a8101c', 'DOUBLE THE OFFER!', 'EVERY LOTTY MUST GO · CALL NOW!', '#8b0a14', '#101014', 72.7);
  } else if (timeSec >= 175 && timeSec < 204) {
    drawSlamCard(20, 54, '#a8101c', '#ffe135', 'WAIT — WE DOUBLED IT!', '4 EASY PAYMENTS · FREE SHIPPING*', '#ffe875', '#f3f4f6', 175);
  } else if (timeSec >= 208) {
    // Quiet late-night ending card
    ctx.fillStyle = 'rgba(12, 12, 16, 0.88)';
    ctx.fillRect(px(20), px(54), px(210), px(34));
    ctx.strokeStyle = '#a8101c';
    ctx.lineWidth = px(2);
    ctx.strokeRect(px(20), px(54), px(210), px(34));
    ctx.fillStyle = '#ffe135';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${px(14)}px sans-serif`;
    ctx.fillText('LOTTY. CALL NOW.', px(34), px(71));
  }

  // ---- SLASHED PRICE STARBURST (upper right, clear of face)
  if (!isOutroQuiet && (timeSec >= 14 || isClimax)) {
    const bx = w - px(96);
    const by = px(122);
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(pulse, pulse);
    ctx.rotate(-0.09);

    // 16-point starburst polygon
    ctx.beginPath();
    const spikes = 16;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? px(66) : px(54);
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const sx = Math.cos(a) * r;
      const sy = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fillStyle = '#a8101c';
    ctx.fill();
    ctx.lineWidth = px(3);
    ctx.strokeStyle = '#ffe135';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Crossed out old price
    ctx.fillStyle = '#f3f4f6';
    ctx.font = `800 ${px(11)}px sans-serif`;
    ctx.fillText('$499.99  $199.99', 0, -px(26));
    ctx.strokeStyle = '#ffe135';
    ctx.lineWidth = px(2);
    ctx.beginPath();
    ctx.moveTo(-px(42), -px(23));
    ctx.lineTo(px(42), -px(29));
    ctx.stroke();

    ctx.fillStyle = '#ffe135';
    ctx.font = `900 ${px(11)}px sans-serif`;
    ctx.fillText('ONLY', 0, -px(11));

    ctx.fillStyle = '#ffe875';
    ctx.font = `900 ${px(25)}px sans-serif`;
    ctx.fillText('$19.99', 0, px(8));

    ctx.fillStyle = '#f3f4f6';
    ctx.font = `800 ${px(10)}px sans-serif`;
    ctx.fillText('4 EASY PAYMENTS', 0, px(27));
    ctx.restore();

    // Guarantee badge under starburst during mid/build sections
    if (timeSec >= 24 && timeSec < 126) {
      ctx.fillStyle = 'rgba(15, 22, 36, 0.92)';
      ctx.fillRect(w - px(164), px(198), px(144), px(24));
      ctx.strokeStyle = '#38d9ff';
      ctx.lineWidth = px(1.5);
      ctx.strokeRect(w - px(164), px(198), px(144), px(24));
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${px(10)}px sans-serif`;
      ctx.fillText('30 DAY GUARANTEE · FREE S&H*', w - px(92), px(210));
    }
  }

  // ---- FEATURE CALLOUT POINTERS (during hero medium/close windows, pointed cleanly from outer margins)
  if ((timeSec >= 10 && timeSec < 19.5) || (timeSec >= 88 && timeSec < 102)) {
    const callouts: { x: number; y: number; tx: number; ty: number; text: string }[] =
      timeSec < 20
        ? [
            { x: 650, y: 245, tx: 520, ty: 205, text: 'HEADPHONES INCLUDED.' },
            { x: 650, y: 315, tx: 525, ty: 295, text: 'REAL HAIR.' },
            { x: 650, y: 390, tx: 518, ty: 380, text: 'BATTERIES NOT INCLUDED.' },
          ]
        : [
            { x: 48, y: 230, tx: 390, ty: 215, text: 'LOOKS AT YOU.' },
            { x: 48, y: 300, tx: 405, ty: 290, text: 'SINGS.' },
            { x: 48, y: 370, tx: 410, ty: 395, text: 'STANDS.' },
          ];
    callouts.forEach((c) => {
      ctx.strokeStyle = '#ffe135';
      ctx.lineWidth = px(2);
      ctx.beginPath();
      ctx.moveTo(px(c.x + (c.x > 400 ? -4 : 175)), px(c.y + 12));
      ctx.lineTo(px(c.tx), px(c.ty));
      ctx.stroke();

      ctx.fillStyle = '#ffe135';
      ctx.beginPath();
      ctx.arc(px(c.tx), px(c.ty), px(4), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(12, 10, 8, 0.9)';
      ctx.fillRect(px(c.x), px(c.y), px(188), px(24));
      ctx.strokeStyle = '#ffe135';
      ctx.strokeRect(px(c.x), px(c.y), px(188), px(24));
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${px(11)}px sans-serif`;
      ctx.fillText(c.text, px(c.x + 8), px(c.y + 12));
    });
  }

  // ---- TESTIMONIAL LOWER-THIRD (above the permanent 1-800 banner)
  const testimonials: { t0: number; t1: number; name: string; quote: string }[] = [
    { t0: 54, t1: 62, name: 'RESULTS MAY VARY', quote: 'BEFORE: EMPTY ROOM · AFTER: LOTTY IS THERE' },
    { t0: 84, t1: 99, name: 'MARCUS, OHIO · ★★★★★', quote: '"I DON\'T KNOW WHAT HE DOES. 5 STARS."' },
    { t0: 99, t1: 114, name: 'SATISFIED CUSTOMER · ★★★★★', quote: '"HE CAME WITH ANOTHER ONE."' },
    { t0: 114, t1: 126, name: 'MARCUS, OHIO · ★★★★★', quote: '"MY KIDS LOVE HIM. HE DOESN\'T MOVE."' },
    { t0: 152, t1: 175, name: 'SATISFIED CUSTOMER · ★★★★★', quote: '"I ORDERED ONE. I HAVE NINE."' },
  ];
  const activeTest = testimonials.find((it) => timeSec >= it.t0 && timeSec < it.t1);
  if (activeTest) {
    const barY = h - px(124);
    ctx.fillStyle = 'rgba(16, 12, 10, 0.92)';
    ctx.fillRect(px(90), barY, w - px(180), px(46));
    ctx.fillStyle = '#ffe135';
    ctx.fillRect(px(90), barY, px(8), px(46));

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffe135';
    ctx.font = `900 ${px(11)}px sans-serif`;
    ctx.fillText(`${activeTest.name}   *actor portrayal`, px(108), barY + px(6));

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${px(14)}px sans-serif`;
    ctx.fillText(activeTest.quote, px(108), barY + px(23));
  }

  // ---- PERMANENT FLOATING 1-800-LOTTY BANNER + CRAWLING FINE PRINT (EVERY FRAME)
  const bannerH = px(68);
  const bannerY = h - bannerH;
  ctx.fillStyle = 'rgba(10, 10, 14, 0.94)';
  ctx.fillRect(0, bannerY, w, bannerH);
  ctx.fillStyle = '#a8101c';
  ctx.fillRect(0, bannerY, w, px(3));

  const mainPulse = 1 + s.beatPulse * 0.03 + s.climaxFactor * 0.06;
  ctx.save();
  ctx.translate(w * 0.5, bannerY + px(25));
  ctx.scale(mainPulse, mainPulse);
  ctx.textBaseline = 'middle';

  // CALL NOW tag
  ctx.fillStyle = isClimax && Math.floor(timeSec * 6) % 2 === 0 ? '#ffe135' : '#a8101c';
  ctx.fillRect(-px(230), -px(13), px(102), px(26));
  ctx.fillStyle = isClimax && Math.floor(timeSec * 6) % 2 === 0 ? '#101014' : '#ffe875';
  ctx.textAlign = 'center';
  ctx.font = `900 ${px(14)}px sans-serif`;
  ctx.fillText('CALL NOW', -px(179), 0);

  // 1-800-LOTTY
  ctx.fillStyle = '#f3f4f6';
  ctx.textAlign = 'center';
  ctx.font = `900 ${px(30)}px sans-serif`;
  ctx.fillText('1-800-LOTTY', px(24), px(1));

  // ORDER TODAY box
  ctx.fillStyle = '#7a0a14';
  ctx.fillRect(px(152), -px(12), px(96), px(24));
  ctx.fillStyle = '#ffe875';
  ctx.font = `900 ${px(11)}px sans-serif`;
  ctx.fillText('ORDER TODAY', px(200), 0);
  ctx.restore();

  // Crawling Fine Print underneath
  const fineY = h - px(21);
  ctx.fillStyle = '#0c0c10';
  ctx.fillRect(0, fineY, w, px(21));
  ctx.strokeStyle = 'rgba(180,20,32,0.45)';
  ctx.lineWidth = px(1);
  ctx.beginPath();
  ctx.moveTo(0, fineY);
  ctx.lineTo(w, fineY);
  ctx.stroke();

  const fineText =
    '*just pay separate shipping and handling. lotty may multiply. no refunds. do not taunt lotty. lotty may stare. second lotty may also stare. offer not available in stores. if lotty begins singing, let him finish. allow 6-8 weeks for delivery. he is already in your area.   •   ';
  ctx.font = `600 ${px(11)}px sans-serif`;
  ctx.fillStyle = '#d1d5db';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const textW = Math.max(1, ctx.measureText(fineText).width);
  const scrollX = -((timeSec * px(72)) % textW);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, fineY, w, px(21));
  ctx.clip();
  ctx.fillText(fineText, scrollX, fineY + px(11));
  ctx.fillText(fineText, scrollX + textW, fineY + px(11));
  ctx.fillText(fineText, scrollX + textW * 2, fineY + px(11));
  ctx.restore();

  ctx.restore();
  void clamp01;
}
