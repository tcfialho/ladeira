'use strict';
const $ = id => document.getElementById(id);
const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const items = value => Array.isArray(value) ? value : [];
const badge = status => {
  const value = String(status || 'Aguardando');
  const low = value.toLocaleLowerCase('pt-BR');
  const kind = /rejeit|pior|falh|erro|descart/.test(low) ? 'bad' : /aguard|pend|review|paus|conclu|parad/.test(low) ? 'neutral' : '';
  return `<span class="badge ${kind}">${safe(value)}</span>`;
};
const text = (id, value) => { $(id).textContent = value; };
const empty = text => `<div class="empty">${safe(text)}</div>`;
const dateText = value => {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : new Intl.DateTimeFormat('pt-BR', {day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'}).format(parsed);
};
function render(data) {
  const agents = items(data.agents), reviews = items(data.reviews), images = items(data.images), candidates = items(data.candidates);
  text('connection', 'DADOS CONECTADOS');
  text('project-status', data.status || 'Em andamento');
  text('summary', data.summary || 'Aguardando informações do projeto.');
  text('agent-count', String(agents.length));
  text('review-count', String(reviews.length));
  text('updated', dateText(data.updated_at));
  $('candidates').innerHTML = candidates.length ? candidates.map(c => {
    // Candidate links stay on this server and cannot escape the candidates directory.
    const path = typeof c.path === 'string' && /^\.\.\/candidates\/[a-z0-9_-]+\/(?:index\.html)?$/i.test(c.path) ? c.path : '';
    return `<article class="card"><div class="card-top"><span class="index">VERSÃO CANDIDATA</span>${badge(c.status)}</div><h3>${safe(c.name || 'Candidata')}</h3><p>${safe(c.description || 'Versão isolada para avaliação.')}</p>${path ? `<p class="task"><a href="${safe(path)}">Abrir candidata ↗</a></p>` : '<p class="task">Link indisponível.</p>'}</article>`;
  }).join('') : empty('Nenhuma candidata cadastrada.');
  const isActive = a => /^(em andamento|em avaliação)$/i.test(String(a.status || '').trim());
  const activeAgents = agents.filter(isActive), completedAgents = agents.filter(a => !isActive(a));
  const agentCards = list => list.map((a, i) => `<article class="card"><div class="card-top"><span class="index">${String(i + 1).padStart(2, '0')} / EQUIPE</span>${badge(a.status)}</div><h3>${safe(a.name || 'Agente')}</h3><p>${safe(a.role || '')}</p><p class="task">${safe(a.task || 'Sem tarefa informada.')}</p></article>`).join('');
  $('agents').innerHTML = activeAgents.length ? agentCards(activeAgents) : empty('Nenhuma tarefa ativa informada.');
  $('completed-agents').innerHTML = completedAgents.length ? agentCards(completedAgents) : empty('Nenhuma outra tarefa registrada.');
  $('reviews').innerHTML = reviews.length ? reviews.map(r => `<article class="review"><div>${badge(r.status)}<p><time>${safe(dateText(r.date))}</time></p></div><div><h3>${safe(r.title || 'Avaliação')}</h3><p>${safe(r.summary || r.feedback || 'Sem parecer registrado.')}</p>${r.summary && r.feedback ? `<p>${safe(r.feedback)}</p>` : ''}</div></article>`).join('') : empty('Nenhuma avaliação registrada. As candidatas aparecerão aqui quando forem analisadas.');
  const integrated = items(data.integrations).filter(entry => /^(aprovado|integrado)$/i.test(String(entry.status || '').trim()));
  const localImage = path => typeof path === 'string' && /^(?:\.\.\/)?[a-z0-9_-]+(?:\/[a-z0-9_.-]+)*\.(?:png|jpe?g|webp)$/i.test(path) && !path.replace(/^\.\.\//, '').split('/').includes('..') ? path : '';
  const visual = (label, path) => { const src = localImage(path); return src ? `<figure><img loading="lazy" src="${safe(src)}" alt="${safe(label)}"><figcaption>${safe(label)}</figcaption></figure>` : `<figure class="empty">${safe(label)}: imagem indisponível.</figure>`; };
  $('integrations').innerHTML = integrated.length ? integrated.map(entry => `<article class="integration"><div class="integration-heading">${badge(entry.status)}<time>${safe(dateText(entry.date))}</time></div><h3>${safe(entry.title || 'Melhoria integrada')}</h3><p>${safe(entry.description || 'Descrição não informada.')}</p><div class="integration-pair">${visual('Antes', entry.before)}${visual('Depois', entry.after)}</div></article>`).join('') : empty('Nenhuma melhoria aprovada ou integrada foi registrada ainda.');
  $('gallery').innerHTML = images.length ? images.map(image => {
    const path = typeof image.src === 'string' && !/^(?:[a-z]+:|\/\/)/i.test(image.src) ? image.src : '';
    if (!path) return '';
    return `<a class="gallery-item" href="${safe(path)}" target="_blank" rel="noopener"><img loading="lazy" src="${safe(path)}" alt="${safe(image.title || 'Imagem da avaliação')}"><div><strong>${safe(image.title || 'Registro visual')}</strong><p>${safe(image.caption || image.status || '')}</p></div></a>`;
  }).join('') || empty('Não há imagens locais disponíveis.') : empty('Nenhuma imagem registrada ainda.');
}
async function refresh() {
  try {
    const response = await fetch('../progress.json', {cache: 'no-store'});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    render(await response.json());
  } catch (error) {
    text('connection', 'AGUARDANDO DADOS');
    text('project-status', 'Aguardando progresso');
    text('summary', 'O arquivo progress.json ainda não está disponível. Sirva esta pasta por um servidor local para carregar os dados.');
    $('candidates').innerHTML = empty('Aguardando candidatas.');
    $('agents').innerHTML = empty('Aguardando informações da equipe.');
    $('completed-agents').innerHTML = ''; 
    $('reviews').innerHTML = empty('Aguardando avaliações.');
    $('gallery').innerHTML = empty('Aguardando imagens.');
    $('integrations').innerHTML = empty('Aguardando dados de evolução.');
  }
}
refresh();
setInterval(refresh, 5000);

const isRemovedKind = kind => /remov|delet|apag|excl/i.test(String(kind || ''));
const isImagePath = path => /\.(?:png|jpe?g|webp)$/i.test(String(path || '').trim());
const safeMediaUrl = rawPath => {
  const raw = String(rawPath || '').trim();
  if (!raw || /^(?:[a-z]+:|\/\/)/i.test(raw)) return '';
  const withoutPrefix = raw.replace(/^\.\.\//, '').replace(/^\/+/, '');
  if (!withoutPrefix) return '';
  const parts = withoutPrefix.split('/').filter(Boolean);
  if (parts.some(part => part === '..' || part === '.')) return '';
  if (!isImagePath(parts[parts.length - 1])) return '';
  return '../' + parts.map(encodeURIComponent).join('/');
};
const fileLabel = rawPath => {
  const clean = String(rawPath || '').trim().replace(/\/+$/, '');
  if (!clean) return 'Arquivo';
  const parts = clean.split('/').filter(Boolean);
  return parts[parts.length - 1] || clean;
};
const pathHint = rawPath => {
  const clean = String(rawPath || '').trim().replace(/^\.\.\//, '').replace(/\/+$/, '');
  const parts = clean.split('/').filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join('/') : '';
};

const liveActivityEl = $('live-activity');
if (liveActivityEl) {
  liveActivityEl.addEventListener('error', event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    const link = img.closest('.live-thumb');
    if (!link) return;
    const card = link.closest('.live-item');
    link.remove();
    if (card) card.classList.remove('has-thumb');
  }, true);
}

async function refreshLive() {
  try {
    const response = await fetch('../live.json', {cache: 'no-store'});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    text('live-updated', 'Monitor atualizado: ' + dateText(data.updated_at));
    const records = [['Candidata', data.candidates], ['Imagem', data.images], ['Evento', data.events]].flatMap(([type, list]) => items(list).map(item => ({type, ...item, path: item.path || item.src || '', updated_at: item.updated_at || item.at || ''})));
    records.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
    liveActivityEl.innerHTML = records.length ? records.map(record => {
      const removed = isRemovedKind(record.kind);
      const label = record.name || record.title || fileLabel(record.path);
      const folder = pathHint(record.path);
      const statusText = record.kind ? String(record.kind) : '';
      const statusBadge = statusText ? `<span class="badge ${removed ? 'bad' : 'neutral'}">${safe(statusText)}</span>` : '';
      const thumbUrl = !removed ? safeMediaUrl(record.path) : '';
      const thumb = thumbUrl ? `<a class="live-thumb" href="${safe(thumbUrl)}" target="_blank" rel="noopener" title="Abrir ${safe(label)}" aria-label="Abrir ${safe(label)}"><img loading="lazy" src="${safe(thumbUrl)}" alt="${safe(label)}"></a>` : '';
      return `<article class="review live-item${thumb ? ' has-thumb' : ''}"><div class="live-meta-col"><span class="index">${safe(record.type)}</span>${statusBadge}</div><div class="live-body"><h3>${safe(label)}</h3><p class="live-meta"><time>${safe(dateText(record.updated_at))}</time>${folder ? `<span class="live-folder">${safe(folder)}</span>` : ''}</p></div>${thumb}</article>`;
    }).join('') : empty('Nenhuma alteração registrada.');
  } catch (error) {
    text('live-updated', 'Monitor indisponível; os dados do projeto continuam abaixo.');
    liveActivityEl.innerHTML = empty('Aguardando monitor local.');
  }
}
refreshLive();
setInterval(refreshLive, 5000);
