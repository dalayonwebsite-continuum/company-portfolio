/** Shared DALAYON notification design. All supplied content is rendered as text. */
const brand = {
  forest: '#10372e', background: '#f8faf7', surface: '#e7f1e8',
  border: '#d7e2d9', lime: '#b5e781', muted: '#53665d', white: '#ffffff',
};

const font = 'Arial,Helvetica,sans-serif';
const htmlEscapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => htmlEscapes[character]);
}

function multiline(value) {
  return escapeHtml(value).replace(/\r\n|\r|\n/g, '<br>');
}

function checkedAction(action) {
  const url = new URL(action.url);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('DALAYON email actions require an HTTPS destination.');
  }
  return action;
}

function sectionHtml({ heading, text, rows = [] }) {
  return `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 18px;border-collapse:separate;">
    <tr><td bgcolor="${brand.background}" style="padding:16px;border:1px solid ${brand.border};border-radius:8px;background-color:${brand.background};overflow-wrap:anywhere;">
      ${heading ? `<h2 style="margin:0 0 8px;font-family:${font};font-size:16px;line-height:22px;color:${brand.forest};">${escapeHtml(heading)}</h2>` : ''}
      ${text ? `<p style="margin:0;font-family:${font};font-size:15px;line-height:23px;color:${brand.forest};word-break:break-word;">${multiline(text)}</p>` : ''}
      ${rows.map(({ label, value }) => `<p style="margin:8px 0 0;font-family:${font};font-size:14px;line-height:21px;color:${brand.forest};word-break:break-word;"><strong>${escapeHtml(label)}:</strong> ${multiline(value)}</p>`).join('')}
    </td></tr>
  </table>`;
}

function actionHtml({ label, url }, index) {
  const color = index === 0 ? brand.lime : brand.surface;
  return `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 10px;">
    <tr><td align="center" bgcolor="${color}" style="border-radius:7px;background-color:${color};mso-padding-alt:14px 20px;">
      <a href="${escapeHtml(url)}" style="display:block;padding:14px 20px;border:1px solid ${color};border-radius:7px;font-family:${font};font-size:16px;line-height:22px;font-weight:bold;color:${brand.forest};text-decoration:none;text-align:center;">${escapeHtml(label)}</a>
    </td></tr>
  </table>`;
}

export function renderDalayonEmail({ eyebrow, title, intro, sections = [], actions = [], footer }) {
  const checkedActions = actions.map(checkedAction);
  const text = [
    'DALAYON CONTINUUM OPC', eyebrow, title, '', intro,
    ...sections.flatMap(section => ['', section.heading, section.text, ...(section.rows ?? []).map(({ label, value }) => `${label}: ${value}`)]),
    ...checkedActions.flatMap(({ label, url }) => ['', label, url]), '', footer,
  ].filter(value => value !== undefined).join('\r\n');

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background-color:${brand.background};font-family:${font};color:${brand.forest};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="${brand.background}" style="width:100%;background-color:${brand.background};">
    <tr><td align="center" style="padding:24px 12px;">
      <!--[if mso]><table role="presentation" width="620" border="0" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="${brand.white}" style="width:100%;max-width:620px;border:1px solid ${brand.border};border-radius:12px;border-collapse:separate;background-color:${brand.white};">
        <tr><td bgcolor="${brand.forest}" style="padding:24px 24px 20px;border-radius:11px 11px 0 0;background-color:${brand.forest};">
          <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;">
            <tr>
              <td valign="middle"><span style="display:block;font-family:${font};font-size:29px;line-height:31px;font-weight:bold;color:${brand.white};">dalayon</span><span style="display:block;font-family:${font};margin-top:3px;font-size:9px;line-height:13px;font-weight:bold;letter-spacing:1.5px;color:${brand.white};">CONTINUUM OPC</span></td>
              <td align="right" valign="middle" style="padding-left:8px;font-family:${font};font-size:11px;line-height:16px;letter-spacing:1px;font-weight:bold;color:${brand.lime};">${escapeHtml(eyebrow)}</td>
            </tr>
          </table>
        </td></tr>
        <tr><td bgcolor="${brand.lime}" height="4" style="height:4px;font-size:1px;line-height:4px;background-color:${brand.lime};">&nbsp;</td></tr>
        <tr><td style="padding:28px 24px 26px;">
          <h1 style="margin:0 0 12px;font-family:${font};font-size:29px;line-height:35px;letter-spacing:-0.5px;color:${brand.forest};font-weight:bold;">${escapeHtml(title)}</h1>
          ${intro ? `<p style="margin:0 0 22px;font-family:${font};font-size:15px;line-height:23px;color:${brand.muted};overflow-wrap:anywhere;">${multiline(intro)}</p>` : ''}
          ${sections.map(sectionHtml).join('')}
          ${checkedActions.map(actionHtml).join('')}
        </td></tr>
        <tr><td bgcolor="${brand.background}" style="padding:17px 24px;border-top:1px solid ${brand.border};border-radius:0 0 11px 11px;background-color:${brand.background};">
          <p style="margin:0 0 3px;font-family:${font};font-size:12px;line-height:18px;font-weight:bold;color:${brand.forest};">DALAYON CONTINUUM OPC</p>
          <p style="margin:0;font-family:${font};font-size:12px;line-height:18px;color:${brand.muted};">${multiline(footer)}</p>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body></html>`;

  return { text, html };
}
