import { buildCertificateVerifyUrl, formatCertificateDate } from '@/src/lib/certificates';
import type { Certificate } from '@/src/types';

function loadLogoImage(): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 1800);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = '/favicon.png';
  });
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawCornerFlourish(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dx: number,
  dy: number,
  color: string
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x, y + dy * 46);
  ctx.lineTo(x, y);
  ctx.lineTo(x + dx * 46, y);
  ctx.stroke();

  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + dx * 12, y + dy * 34);
  ctx.lineTo(x + dx * 12, y + dy * 12);
  ctx.lineTo(x + dx * 34, y + dy * 12);
  ctx.stroke();
  ctx.restore();
}

function drawSeal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  accent: string,
  secondary: string,
  revoked: boolean
) {
  ctx.save();
  const points = 24;
  const outerR = 112;
  const innerR = 96;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = revoked ? '#A1452C' : accent;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 80, 0, Math.PI * 2);
  ctx.fillStyle = secondary;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#FFFDF9';
  ctx.stroke();

  ctx.fillStyle = '#FFFDF9';
  ctx.textAlign = 'center';
  ctx.font = '700 20px Georgia, serif';
  ctx.fillText('SKILLSWAP', cx, cy - 10);
  ctx.font = '600 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(revoked ? 'REVOKED' : 'VERIFIED', cx, cy + 16);
  ctx.font = '500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('CREDENTIAL', cx, cy + 36);
  ctx.restore();
}

export async function renderCertificateToCanvas(cert: Certificate): Promise<HTMLCanvasElement> {
  const W = 2200;
  const H = 1556;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize PDF canvas renderer.');
  }

  const accent = cert.accentColor || '#8C6239';
  const secondary = cert.secondaryColor || '#231B15';

  // 1. Background Surface by Layout Style
  if (cert.layoutStyle === 'royal-crest') {
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#FDFBF7');
    bgGrad.addColorStop(1, '#F3EDE1');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Top & bottom royal ribbon bands
    ctx.fillStyle = secondary;
    ctx.fillRect(0, 0, W, 38);
    ctx.fillRect(0, H - 38, W, 38);
  } else if (cert.layoutStyle === 'modern-glass') {
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#FFFFFF');
    bgGrad.addColorStop(0.55, '#F5F8FC');
    bgGrad.addColorStop(1, '#EEF4FB');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(W - 220, 210, 320, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(200, H - 180, 260, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    // classic-editorial
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#FFFDF9');
    bgGrad.addColorStop(1, '#F7F1E6');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);
  }

  // 2. Framing Borders
  if (cert.showBorder) {
    ctx.strokeStyle = secondary;
    ctx.lineWidth = cert.layoutStyle === 'modern-glass' ? 3 : 5;
    ctx.strokeRect(56, 56, W - 112, H - 112);

    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(76, 76, W - 152, H - 152);

    if (cert.layoutStyle !== 'modern-glass') {
      drawCornerFlourish(ctx, 92, 92, 1, 1, accent);
      drawCornerFlourish(ctx, W - 92, 92, -1, 1, accent);
      drawCornerFlourish(ctx, 92, H - 92, 1, -1, accent);
      drawCornerFlourish(ctx, W - 92, H - 92, -1, -1, accent);
    }
  }

  // 3. Brand Header (SkillSwap Logo + Wordmark)
  const logoImg = await loadLogoImage();
  const brandY = 175;
  ctx.save();
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2 - 128, brandY - 12, 34, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(logoImg, W / 2 - 162, brandY - 46, 68, 68);
    ctx.restore();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(W / 2 - 128, brandY - 12, 34, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.arc(W / 2 - 128, brandY - 12, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFDF9';
    ctx.font = '700 28px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('S', W / 2 - 128, brandY - 2);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = secondary;
  ctx.font = '700 48px Georgia, serif';
  ctx.fillText('SkillSwap', W / 2 - 76, brandY + 4);
  ctx.restore();

  // 4. Subtitle & Main Certificate Title
  ctx.textAlign = 'center';
  if (cert.subtitle) {
    ctx.fillStyle = accent;
    ctx.font = '600 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(cert.subtitle.toUpperCase(), W / 2, 275);
  }

  ctx.fillStyle = secondary;
  ctx.font =
    cert.layoutStyle === 'modern-glass'
      ? '700 78px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
      : '700 84px Georgia, serif';
  ctx.fillText(cert.title || 'Certificate of Completion', W / 2, 372);

  // Subtle divider line
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 180, 412);
  ctx.lineTo(W / 2 + 180, 412);
  ctx.stroke();

  // 5. Body Copy
  ctx.fillStyle = '#5E5044';
  ctx.font = '400 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const bodyLines = wrapCanvasLines(
    ctx,
    cert.bodyText ||
      'This certifies that the learner named below has successfully completed all required lessons and studio coursework in',
    1540
  );
  let cursorY = 490;
  bodyLines.slice(0, 3).forEach((line) => {
    ctx.fillText(line, W / 2, cursorY);
    cursorY += 44;
  });

  // 6. Student Name (Hero Display)
  const studentY = Math.max(635, cursorY + 70);
  ctx.fillStyle = secondary;
  const studentFontSize = cert.studentName.length > 26 ? 68 : 86;
  ctx.font = `700 ${studentFontSize}px Georgia, serif`;
  ctx.fillText(cert.studentName, W / 2, studentY);

  // Underline beneath Student Name
  const nameWidth = Math.min(1150, Math.max(460, ctx.measureText(cert.studentName).width + 90));
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - nameWidth / 2, studentY + 28);
  ctx.lineTo(W / 2 + nameWidth / 2, studentY + 28);
  ctx.stroke();

  // 7. Course Title & Category
  ctx.fillStyle = '#5E5044';
  ctx.font = '500 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('FOR SUCCESSFULLY COMPLETING THE COURSE', W / 2, studentY + 94);

  ctx.fillStyle = accent;
  ctx.font = '700 46px Georgia, serif';
  const courseLines = wrapCanvasLines(ctx, cert.courseTitle, 1620);
  let courseY = studentY + 158;
  courseLines.slice(0, 2).forEach((line) => {
    ctx.fillText(line, W / 2, courseY);
    courseY += 56;
  });

  ctx.fillStyle = '#5E5044';
  ctx.font = '500 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    `${cert.courseCategory}  ·  Instructed by ${cert.creatorName}`,
    W / 2,
    courseY + 14
  );

  // 8. Footer Signatures, Date & Seal
  const footerLineY = H - 270;

  // Left block: Completion Date & Certificate ID
  ctx.textAlign = 'left';
  ctx.fillStyle = secondary;
  ctx.font = '700 30px Georgia, serif';
  ctx.fillText(formatCertificateDate(cert.completionDate), 170, footerLineY - 22);

  ctx.strokeStyle = '#C9B9A3';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(170, footerLineY);
  ctx.lineTo(620, footerLineY);
  ctx.stroke();

  ctx.fillStyle = '#5E5044';
  ctx.font = '600 20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('COMPLETION DATE', 170, footerLineY + 34);

  ctx.fillStyle = secondary;
  ctx.font = '600 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`ID: ${cert.certificateCode}`, 170, footerLineY + 80);

  // Center Seal
  if (cert.showSeal) {
    drawSeal(ctx, W / 2, footerLineY + 10, accent, secondary, cert.revoked);
  }

  // Right block: Issuer Name & Title
  ctx.textAlign = 'right';
  ctx.fillStyle = secondary;
  ctx.font = 'italic 700 34px Georgia, serif';
  ctx.fillText(cert.issuerName || 'SkillSwap Academy', W - 170, footerLineY - 22);

  ctx.strokeStyle = '#C9B9A3';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W - 620, footerLineY);
  ctx.lineTo(W - 170, footerLineY);
  ctx.stroke();

  ctx.fillStyle = '#5E5044';
  ctx.font = '600 20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText((cert.issuerTitle || 'Verified SkillSwap Credential').toUpperCase(), W - 170, footerLineY + 34);

  ctx.fillStyle = '#6E5F50';
  ctx.font = '500 20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`Verify: ${buildCertificateVerifyUrl(cert.certificateCode)}`, W - 170, footerLineY + 80);

  if (cert.revoked) {
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-0.24);
    ctx.fillStyle = 'rgba(161, 69, 44, 0.16)';
    ctx.strokeStyle = 'rgba(161, 69, 44, 0.7)';
    ctx.lineWidth = 6;
    ctx.fillRect(-380, -78, 760, 156);
    ctx.strokeRect(-380, -78, 760, 156);
    ctx.fillStyle = '#A1452C';
    ctx.textAlign = 'center';
    ctx.font = '700 72px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText('REVOKED', 0, 26);
    ctx.restore();
  }

  return canvas;
}

function buildSafeCertificateBasename(cert: Certificate): string {
  const safeCourse =
    cert.courseTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'course';
  return `skillswap-${safeCourse}-${cert.certificateCode}`;
}

export async function renderCertificatePngBlob(cert: Certificate): Promise<Blob> {
  const canvas = await renderCertificateToCanvas(cert);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), 'image/png', 1.0);
  });
  if (!blob || blob.size === 0) {
    throw new Error('Unable to render certificate PNG image.');
  }
  return blob;
}

export async function downloadCertificatePng(cert: Certificate): Promise<void> {
  const blob = await renderCertificatePngBlob(cert);
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `${buildSafeCertificateBasename(cert)}.png`;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
  }
}

export async function downloadCertificatePdf(cert: Certificate): Promise<void> {
  const [{ jsPDF }, canvas] = await Promise.all([
    import('jspdf'),
    renderCertificateToCanvas(cert),
  ]);
  const dataUrl = canvas.toDataURL('image/png', 1.0);
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  pdf.setProperties({
    title: `${cert.courseTitle} — SkillSwap Certificate (${cert.certificateCode})`,
    subject: `Course Completion Certificate for ${cert.studentName}`,
    author: cert.issuerName || 'SkillSwap',
    creator: 'SkillSwap Certificate Engine',
  });

  pdf.addImage(dataUrl, 'PNG', 0, 0, 297, 210, undefined, 'FAST');
  pdf.save(`${buildSafeCertificateBasename(cert)}.pdf`);
}
