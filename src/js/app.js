// ACP-Selbstbewertung – läuft vollständig im Browser.
// Alle Eingaben leben nur in der Variablen `state` im Arbeitsspeicher.
// Kein localStorage, keine Cookies, keine Netzwerkanfragen.
// Einen Zwischenstand speichert nur die Person selbst als Datei auf ihrem Gerät (savefile.js).

import data from '../data/acp-data.js';
import { NA, evaluate, domainResult } from './scoring.js';
import { evaluateStandards } from './standards.js';
import { MAX_FILE_BYTES, createSaveFile, parseSaveFile, saveFileName } from './savefile.js';

const STEPS = [
  { id: 'start', label: 'Start' },
  { id: 'company', label: 'Firmendaten' },
  { id: 'domains', label: 'Domänen' },
  { id: 'questions', label: 'Bewertung' },
  { id: 'result', label: 'Resultat' },
];

const INDUSTRIES = [
  'Bau und Immobilien',
  'Bildung',
  'Dienstleistungen',
  'Energie und Versorgung',
  'Finanzdienstleistungen',
  'Gesundheitswesen',
  'Handel',
  'Industrie und Produktion',
  'IT und Telekommunikation',
  'Öffentliche Verwaltung',
  'Transport und Logistik',
  'Versicherungen',
  'Andere',
];

const SIZES = ['1–9', '10–49', '50–249', '250–999', '1000 und mehr'];

const MAX_IMPROVEMENTS = 10;
const CONTACT_EMAIL = 'training@videotrainer.ch';
const START_TITLE = 'Kostenloser Cybersecurity-Check für KMU · ACP-Selbstbewertung';

const totalControls = data.domains.reduce((sum, d) => sum + d.controls.length, 0);
const requiredDomains = data.domains.filter((d) => !d.conditional);

const state = initialState();

function initialState() {
  return {
    step: 'start',
    company: { name: '', industry: '', size: '', contact: '', date: today() },
    selected: requiredDomains.map((d) => d.id),
    answers: {},
    domainIndex: 0,
    standardsView: data.standards[0].id,
    dirty: false,
    loadNotice: null,
  };
}

function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

const fmt = (score) => (score === null ? '–' : score.toFixed(2));

// ---------------------------------------------------------------------------
// DOM-Hilfsfunktion: erzeugt Elemente ohne innerHTML (CSP-tauglich, kein XSS).

// Typografie für alle Texte, die h() einsetzt. Sichtbar ändert sich nichts; geschützte Zeichen verhindern unschöne Umbrüche:
// Ergänzungsstriche wie «und -prozesse» bleiben zusammen, « · » steht nie am Zeilenanfang, Bezeichnung und Nummer
// («Art. 20», «ISO/IEC 27001», «Score 0», «z. B.») sowie Zahl und Einheit («24 Stunden», «74 Controls») bleiben auf einer Zeile.
const UNITS = 'Stunden|Stunde|Tagen|Tage|Monaten|Monate|Jahren|Jahre|Minuten|Mitarbeitenden|Mitarbeitende|Controls|Control|Domänen|Unterkategorien|Kategorien|Personen';
const UNIT_AFTER_NUMBER = new RegExp(`(\\d) (?=(?:${UNITS})(?!\\p{L}))`, 'gu');
const typo = (text) =>
  text
    .replace(/ -(?=\p{L})/gu, '\u00a0\u2011')
    .replace(/ ·/g, '\u00a0·')
    .replace(/\bz\. (?=B\.)/g, 'z.\u00a0')
    .replace(/\b(Art\.|Kap\.|Abs\.|Nr\.|ISO\/IEC|CHF|EUR|Score|Domäne|Level) (?=\d)/g, '$1\u00a0')
    .replace(UNIT_AFTER_NUMBER, '$1\u00a0');

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : typo(String(child)));
  }
  return el;
}

function button(label, onClick, variant = 'secondary', extra = {}) {
  return h('button', { type: 'button', class: `btn btn-${variant}`, onClick, ...extra }, label);
}

function badge(text, kind) {
  return h('span', { class: `badge badge-${kind}` }, text);
}

function domainBadges(domain) {
  return [
    domain.critical && !domain.conditional ? badge('kritisch', 'critical') : null,
    domain.conditional ? badge('falls anwendbar, dann kritisch', 'conditional') : null,
  ];
}

// ---------------------------------------------------------------------------
// Ablauf

const app = document.getElementById('app');
const stepper = document.getElementById('stepper');

function goTo(step, { focus = true } = {}) {
  state.step = step;
  render();
  window.scrollTo(0, 0);
  if (focus) app.querySelector('h1')?.focus();
}

function render() {
  const view = {
    start: renderStart,
    company: renderCompany,
    domains: renderDomains,
    questions: renderQuestions,
    result: renderResult,
  }[state.step];
  app.replaceChildren(view());
  renderStepper();
  const current = STEPS.find((s) => s.id === state.step);
  // Der Titel der Startseite steht gleich auch in index.html (für Suchmaschinen).
  document.title = state.step === 'start' ? START_TITLE : `${current.label} – ACP-Selbstbewertung`;
}

function renderStepper() {
  const index = STEPS.findIndex((s) => s.id === state.step);
  stepper.replaceChildren(
    ...STEPS.map((s, i) =>
      h(
        'li',
        { class: i < index ? 'done' : i === index ? 'current' : '', 'aria-current': i === index ? 'step' : null },
        h('span', { class: 'step-num', 'aria-hidden': 'true' }, String(i + 1)),
        h('span', { class: 'step-label' }, s.label),
      ),
    ),
  );
}

function privacyNotice(variant = 'full') {
  if (variant === 'result') {
    return h(
      'aside',
      { class: 'privacy privacy-compact', 'aria-label': 'Datenschutzhinweis' },
      h('strong', {}, 'Dieses Resultat wird nirgends gespeichert. '),
      'Sobald Sie die Seite schliessen oder neu laden, ist es gelöscht. Mit «Drucken / als PDF speichern» sichern Sie es lokal auf Ihrem Gerät, ' +
        'mit «Antworten als Datei speichern» Ihre Antworten zum späteren Laden.',
    );
  }
  return h(
    'aside',
    { class: 'privacy privacy-start', 'aria-label': 'Datenschutzhinweis' },
    h('strong', {}, 'Ihre Daten bleiben bei Ihnen. '),
    'Die App speichert nichts und überträgt nichts an einen Server, ohne Cookies und ohne Tracking. Beim Schliessen oder Neuladen der Seite sind alle Eingaben gelöscht. ' +
      'Einen Zwischenstand können Sie als Datei auf Ihrem Gerät speichern und später wieder laden. ' +
      'Behandeln Sie Resultat und Datei vertraulich, denn sie zeigen auch Lücken. ',
    h('a', { href: 'datenschutz.html', target: '_blank', rel: 'noopener' }, 'Datenschutzerklärung (öffnet in neuem Tab)'),
  );
}

// ---------------------------------------------------------------------------
// Schritt 1: Start

function renderStart() {
  return h(
    'section',
    { class: 'view view-start' },
    h('p', { class: 'eyebrow' }, `Active Cyber Program · Framework ${data.version}`),
    h('h1', { tabindex: '-1' }, 'Wie aktiv ist Ihre Cybersecurity?'),
    h(
      'p',
      { class: 'lead' },
      `Prüfen Sie Ihre Organisation anhand von ${totalControls} Controls in ${data.domains.length} Domänen. ` +
        'Sie erhalten sofort Ihren Score, den Reifegrad und Ihre wichtigsten nächsten Schritte.',
    ),
    h(
      'p',
      { class: 'lead' },
      'Für IT-Dienstleister, IT-Verantwortliche und Geschäftsleitungen: eine gemeinsame Grundlage, um den Stand der Cybersecurity zu zeigen und zu besprechen.',
    ),
    h(
      'ul',
      { class: 'facts' },
      h('li', {}, 'Kostenlos und ohne Anmeldung'),
      h('li', {}, 'Rund 45–60 Minuten für alle Domänen'),
      h('li', {}, 'Einzelne Domänen in wenigen Minuten'),
      h('li', {}, 'Zwischenstand als Datei speichern und später weitermachen'),
      h('li', {}, 'Zugeordnet zu NIS2, ISO/IEC 27001, NIST CSF und KI-Standards'),
    ),
    privacyNotice(),
    h(
      'ol',
      { class: 'how' },
      h('li', {}, h('strong', {}, 'Firmendaten'), h('span', {}, 'freiwillig, nur für die Kopfzeile Ihres Resultats')),
      h('li', {}, h('strong', {}, 'Domänen wählen'), h('span', {}, 'alle oder nur die Bereiche, die Sie interessieren')),
      h('li', {}, h('strong', {}, 'Controls bewerten'), h('span', {}, 'je Control eine Einschätzung von 0 bis 3')),
      h('li', {}, h('strong', {}, 'Resultat ansehen'), h('span', {}, 'Score, Reifegrad, nächste Schritte und Bezug zu Standards')),
    ),
    h(
      'div',
      { class: 'actions actions-start' },
      button('Selbstbewertung starten', () => goTo('company'), 'primary'),
      button('Gespeicherte Bewertung laden', () => fileInput.click()),
    ),
    h(
      'p',
      { class: 'note' },
      'Die Selbstbewertung ersetzt kein ACP-Assessment. Eine ACP-Zertifizierung kann ausschliesslich durch Wechsler Information Solution erteilt werden.',
    ),
    startAbout(),
  );
}

// «Wofür ACP steht»: kurzer Einstieg in die Haltung von ACP, ausführlich auf der Seite «Über ACP».
// Gleicher Inhalt wie der statische Block in index.html.
function startAbout() {
  const link = (href, text, description) =>
    h(
      'li',
      {},
      h('a', { href, target: '_blank', rel: 'noopener' }, text, h('span', { class: 'arrow', 'aria-hidden': 'true' }, '→')),
      h('span', { class: 'start-about-desc' }, description),
    );
  return h(
    'section',
    { class: 'start-about', 'aria-labelledby': 'start-about-title' },
    h(
      'div',
      {},
      h('h2', { id: 'start-about-title' }, 'Wofür ACP steht'),
      h(
        'p',
        { class: 'start-about-claim' },
        'Cybersecurity beginnt bei der Geschäftsleitung, nicht beim ',
        h('span', { class: 'nowrap' }, 'IT-Team'),
        ' oder beim ',
        h('span', { class: 'nowrap' }, 'IT-Dienstleister'),
        '.',
      ),
      h('p', {}, 'Aufgaben lassen sich delegieren, die Verantwortung nicht.'),
    ),
    h(
      'ul',
      { class: 'start-about-links' },
      link('ueber-acp.html', 'Mehr über ACP', 'Was ACP prüft, was Sie erhalten und was die Selbstbewertung nicht ist'),
      link('unterstuetzung.html', 'Unterstützung und Preise', ['Begleitung, Schulungen, offizielles ', h('span', { class: 'nowrap' }, 'ACP-Assessment'), ' und Richtpreise']),
    ),
  );
}

// ---------------------------------------------------------------------------
// Schritt 2: Firmendaten

function renderCompany() {
  const c = state.company;
  const update = (field) => (event) => {
    c[field] = event.target.value;
    state.dirty = true;
  };
  const field = (id, label, control, hint) =>
    h('div', { class: 'field' }, h('label', { for: id }, label), control, hint ? h('p', { class: 'hint', id: `${id}-hint` }, hint) : null);
  const select = (id, field, options) =>
    h(
      'select',
      { id, onChange: update(field) },
      h('option', { value: '' }, 'Bitte wählen'),
      options.map((o) => h('option', { value: o, selected: c[field] === o }, o)),
    );

  const form = h(
    'form',
    {
      class: 'card form',
      autocomplete: 'off',
      onSubmit: (e) => {
        e.preventDefault();
        goTo('domains');
      },
    },
    field('company-name', 'Firmenname', h('input', { id: 'company-name', type: 'text', maxlength: '120', value: c.name, autocomplete: 'off', onInput: update('name') })),
    h(
      'div',
      { class: 'field-row' },
      field('company-industry', 'Branche', select('company-industry', 'industry', INDUSTRIES)),
      field('company-size', 'Anzahl Mitarbeitende', select('company-size', 'size', SIZES)),
    ),
    h(
      'div',
      { class: 'field-row' },
      field('company-contact', 'Ansprechperson', h('input', { id: 'company-contact', type: 'text', maxlength: '120', value: c.contact, autocomplete: 'off', onInput: update('contact') })),
      field('company-date', 'Datum der Selbstbewertung', h('input', { id: 'company-date', type: 'date', value: c.date, onInput: update('date') })),
    ),
    h(
      'div',
      { class: 'actions' },
      button('Zurück', () => goTo('start')),
      h('button', { type: 'submit', class: 'btn btn-primary' }, 'Weiter zu den Domänen'),
    ),
  );

  return h(
    'section',
    { class: 'view' },
    h('h1', { tabindex: '-1' }, 'Firmendaten'),
    h(
      'p',
      { class: 'lead' },
      'Alle Angaben sind freiwillig. Sie erscheinen nur in der Kopfzeile Ihres Resultats und in einer Datei, die Sie selbst speichern. Die App überträgt sie nicht.',
    ),
    form,
  );
}

// ---------------------------------------------------------------------------
// Schritt 3: Domänen auswählen

function renderDomains() {
  const summary = h('p', { class: 'selection-summary', 'aria-live': 'polite' });
  const notice = h('div', { 'aria-live': 'polite' });
  const next = button('Weiter zur Bewertung', () => {
    state.domainIndex = 0;
    goTo('questions');
  }, 'primary');

  const cards = data.domains.map((domain) => {
    const checkbox = h('input', {
      type: 'checkbox',
      id: `domain-${domain.id}`,
      checked: state.selected.includes(domain.id),
      onChange: (e) => {
        toggleDomain(domain.id, e.target.checked);
        card.classList.toggle('selected', e.target.checked);
        refresh();
      },
    });
    const card = h(
      'label',
      { class: `domain-card${state.selected.includes(domain.id) ? ' selected' : ''}`, for: `domain-${domain.id}` },
      checkbox,
      h(
        'span',
        { class: 'domain-card-body' },
        h('span', { class: 'domain-num' }, `Domäne ${domain.id}`),
        h('span', { class: 'domain-name' }, domain.name),
        h('span', { class: 'domain-meta' }, `${domain.controls.length} Controls`, ...domainBadges(domain)),
        domain.conditional
          ? h(
              'span',
              { class: 'domain-hint' },
              'Auswählen, sobald Ihre Organisation KI-Systeme entwickelt, betreibt oder nutzt, auch KI-Assistenten oder Chat-Tools, die Mitarbeitende verwenden. ' +
                'Zusätzlich zugeordnet zu NIST AI RMF, ISO/IEC 42001 und der OWASP GenAI LLM Top 10.',
            )
          : null,
      ),
    );
    return { card, checkbox, domain };
  });

  function refresh() {
    const selected = data.domains.filter((d) => state.selected.includes(d.id));
    const controls = selected.reduce((sum, d) => sum + d.controls.length, 0);
    summary.textContent = typo(`${selected.length} von ${data.domains.length} Domänen ausgewählt · ${controls} Controls`);
    next.disabled = selected.length === 0;
    const missing = requiredDomains.filter((d) => !state.selected.includes(d.id));
    const message =
      selected.length === 0
        ? h('p', { class: 'alert alert-warning' }, 'Bitte wählen Sie mindestens eine Domäne aus.')
        : missing.length
          ? h(
              'p',
              { class: 'alert alert-info' },
              h('strong', {}, 'Teilbewertung: '),
              `Sie haben ${missing.length} ${missing.length === 1 ? 'Domäne' : 'Domänen'} abgewählt, die im ACP immer bewertet werden. ` +
                'Ihr Resultat zeigt Scores für die gewählten Domänen, aber keine Aussage zur Zertifizierungsreife.',
            )
          : null;
    // replaceChildren(null) würde den Text «null» einfügen, deshalb ohne Argument leeren.
    notice.replaceChildren(...(message ? [message] : []));
  }

  function setAll(checked) {
    for (const { card, checkbox, domain } of cards) {
      checkbox.checked = checked;
      card.classList.toggle('selected', checked);
      toggleDomain(domain.id, checked);
    }
    refresh();
  }

  refresh();

  return h(
    'section',
    { class: 'view' },
    h('h1', { tabindex: '-1' }, 'Domänen auswählen'),
    h(
      'p',
      { class: 'lead' },
      'Für eine vollständige Selbstbewertung nach ACP wählen Sie die Domänen 1 bis 10. Domäne 11 (KI-Sicherheit) kommt dazu, sobald Sie KI-Systeme oder KI-Dienste nutzen, auch KI-Assistenten oder Chat-Tools Ihrer Mitarbeitenden.',
    ),
    h(
      'div',
      { class: 'toolbar' },
      summary,
      h('div', { class: 'toolbar-buttons' }, button('Alle auswählen', () => setAll(true), 'ghost'), button('Auswahl aufheben', () => setAll(false), 'ghost')),
    ),
    h('div', { class: 'domain-grid' }, cards.map((c) => c.card)),
    notice,
    h('div', { class: 'actions' }, button('Zurück', () => goTo('company')), next),
  );
}

function toggleDomain(id, on) {
  const set = new Set(state.selected);
  if (on) set.add(id);
  else set.delete(id);
  state.selected = data.domains.map((d) => d.id).filter((d) => set.has(d));
  state.dirty = true;
}

// ---------------------------------------------------------------------------
// Schritt 4: Controls bewerten

function selectedDomains() {
  return data.domains.filter((d) => state.selected.includes(d.id));
}

function renderQuestions() {
  const domains = selectedDomains();
  state.domainIndex = Math.min(state.domainIndex, domains.length - 1);
  const domain = domains[state.domainIndex];
  const isLast = state.domainIndex === domains.length - 1;

  const progress = h('div', { class: 'progress', 'aria-live': 'polite' });
  const nav = h('nav', { class: 'domain-nav', 'aria-label': 'Domänen' });
  const openNotice = h('div', { 'aria-live': 'assertive' });

  function refreshProgress() {
    const results = domains.map((d) => ({ d, r: domainResult(d, state.answers) }));
    const total = results.reduce((s, x) => s + x.r.total, 0);
    const done = results.reduce((s, x) => s + x.r.total - x.r.open, 0);
    const bar = h('span', { class: 'progress-fill' });
    bar.style.width = `${total ? (done / total) * 100 : 0}%`;
    progress.replaceChildren(
      h('span', { class: 'progress-text' }, `${done} von ${total} Controls bewertet`),
      h('span', { class: 'progress-track', role: 'presentation' }, bar),
    );
    nav.replaceChildren(
      h(
        'ol',
        {},
        results.map(({ d, r }, i) =>
          h(
            'li',
            {},
            h(
              'button',
              {
                type: 'button',
                class: `domain-nav-item${i === state.domainIndex ? ' active' : ''}${r.open === 0 ? ' complete' : ''}`,
                'aria-current': i === state.domainIndex ? 'true' : null,
                onClick: () => {
                  state.domainIndex = i;
                  goTo('questions');
                },
              },
              h('span', { class: 'domain-nav-name' }, `${d.id}. ${d.name}`),
              h('span', { class: 'domain-nav-count' }, `${r.total - r.open}/${r.total}`),
            ),
          ),
        ),
      ),
    );
  }

  function showResult() {
    const open = domains
      .map((d, i) => ({ d, i, r: domainResult(d, state.answers) }))
      .filter((x) => x.r.open > 0);
    if (!open.length) {
      goTo('result');
      return;
    }
    const first = open[0];
    const openTotal = open.reduce((s, x) => s + x.r.open, 0);
    openNotice.replaceChildren(
      h(
        'div',
        { class: 'alert alert-warning' },
        h('p', {}, h('strong', {}, `Noch ${openTotal} ${openTotal === 1 ? 'Control' : 'Controls'} offen. `), 'Bitte bewerten Sie alle Controls, damit das Resultat aussagekräftig ist.'),
        h('ul', {}, open.map((x) => h('li', {}, `${x.d.id}. ${x.d.name}: ${x.r.open} offen`))),
        button('Zum ersten offenen Control', () => {
          state.domainIndex = first.i;
          goTo('questions', { focus: false });
          const id = first.d.controls.find((c) => isOpen(c)).id;
          const card = document.getElementById(controlDomId(id));
          card?.scrollIntoView({ block: 'center' });
          card?.querySelector('input:not([disabled])')?.focus();
        }),
      ),
    );
    openNotice.querySelector('button').focus();
  }

  refreshProgress();
  const notice = state.loadNotice;
  state.loadNotice = null;

  return h(
    'section',
    { class: 'view view-questions' },
    h('div', { class: 'progress-head' }, progress, button('Zwischenstand speichern', saveProgress, 'ghost')),
    notice
      ? h('div', { class: 'alert alert-info load-notice', role: 'status' }, notice.map((line) => h('p', {}, line)))
      : null,
    h(
      'div',
      { class: 'questions-layout' },
      nav,
      h(
        'div',
        { class: 'questions-main' },
        h('p', { class: 'eyebrow' }, `Domäne ${domain.id} von ${data.domains.length} · ${domain.nameEn}`),
        h('h1', { tabindex: '-1' }, domain.name, ' ', ...domainBadges(domain)),
        domain.critical
          ? h('p', { class: 'note' }, `Kritische Domäne: Für eine Zertifizierung muss der Domänenscore mindestens ${data.criticalThreshold.toFixed(2)} betragen.`)
          : null,
        scaleLegend(),
        glossaryLegend(),
        domain.controls.map((control) => controlCard(control, domain, refreshProgress)),
        openNotice,
        h(
          'div',
          { class: 'actions' },
          button('Zurück', () => {
            if (state.domainIndex === 0) goTo('domains');
            else {
              state.domainIndex -= 1;
              goTo('questions');
            }
          }),
          isLast
            ? button('Resultat anzeigen', showResult, 'primary')
            : button(`Weiter: ${domains[state.domainIndex + 1].name}`, () => {
                state.domainIndex += 1;
                goTo('questions');
              }, 'primary'),
        ),
      ),
    ),
  );
}

function isOpen(control) {
  const a = state.answers[control.id];
  return !(a === 0 || a === 1 || a === 2 || a === 3 || (a === NA && !control.ko));
}

const controlDomId = (id) => `control-${id.replace('.', '-')}`;

function scaleLegend() {
  return h(
    'details',
    { class: 'scale-legend' },
    h('summary', {}, 'Bewertungsskala anzeigen'),
    h(
      'dl',
      {},
      data.scale.map((s) => [h('dt', {}, `${s.score} – ${s.label}`), h('dd', {}, s.description)]),
      h('dt', {}, 'N/A – Nicht anwendbar'),
      h('dd', {}, 'Das Thema existiert in Ihrer Organisation nicht (z. B. kein WLAN). Nicht anwendbare Controls zählen nicht zum Domänenscore. Im ACP-Assessment muss jedes N/A begründet sein. Bei Knock-out-Controls ist N/A nicht möglich.'),
    ),
    h('p', { class: 'hint' }, 'Umfasst ein Control mehrere Aspekte, bestimmt der schwächste wesentliche Aspekt den Score. Kleine Organisationen brauchen keine umfangreiche Dokumentation: Kurze, klare Regeln genügen, wenn sie gelebt werden.'),
    h('p', { class: 'hint' }, 'Bei einem echten ACP-Assessment muss jede Bewertung mit Nachweisen belegt sein; ohne Nachweis gilt ein Control als 0.'),
  );
}

function glossaryLegend() {
  if (!data.glossary?.length) return null;
  return h(
    'details',
    { class: 'scale-legend glossary' },
    h('summary', {}, 'Begriffe erklärt (A–Z)'),
    h('dl', {}, data.glossary.map((g) => [h('dt', {}, g.term), h('dd', {}, g.text)])),
  );
}

function guidanceDetails(control) {
  if (!control.guidance) return null;
  const label = (score) => data.scale.find((s) => s.score === score)?.label ?? '';
  return h(
    'details',
    { class: 'guidance' },
    h('summary', {}, 'Bewertungshilfe'),
    h(
      'dl',
      {},
      h('dt', {}, 'Zeigen lassen'),
      h('dd', {}, control.guidance.show),
      h('dt', {}, `Typisch für 2 – ${label(2)}`),
      h('dd', {}, control.guidance.level2),
      h('dt', {}, `Typisch für 3 – ${label(3)}`),
      h('dd', {}, control.guidance.level3),
    ),
  );
}

function refsDetails(control, domain) {
  return h(
    'details',
    { class: 'guidance refs' },
    h('summary', {}, 'Bezug zu Standards'),
    h('dl', {}, control.refs.map((r) => [h('dt', {}, r.name), h('dd', {}, r.text ?? 'kein direkter Bezug')])),
    h(
      'p',
      { class: 'hint' },
      h('a', { href: domain.mappingUrl, target: '_blank', rel: 'noopener' }, 'Control-Mapping im ACP-Framework (Englisch, öffnet in neuem Tab)'),
    ),
  );
}

function controlCard(control, domain, onChange) {
  const name = `answer-${control.id}`;
  const options = [
    ...data.scale.map((s) => ({ value: s.score, short: String(s.score), label: s.label, title: s.description })),
    { value: NA, short: 'N/A', label: 'Nicht anwendbar', title: 'Das Thema existiert in Ihrer Organisation nicht.' },
  ];
  const card = h(
    'article',
    { class: `control${isOpen(control) ? '' : ' answered'}`, id: controlDomId(control.id), 'aria-labelledby': `${controlDomId(control.id)}-title` },
    h(
      'header',
      { class: 'control-head' },
      h('span', { class: 'control-id' }, control.id),
      h('h2', { id: `${controlDomId(control.id)}-title` }, control.text),
      control.ko ? badge('Knock-out', 'ko') : null,
    ),
    h('ul', { class: 'questions' }, control.questions.map((q) => h('li', {}, q))),
    guidanceDetails(control),
    refsDetails(control, domain),
    h(
      'fieldset',
      { class: 'rating' },
      h('legend', { class: 'visually-hidden' }, `Bewertung für Control ${control.id}`),
      options.map((o) => {
        const disabled = o.value === NA && control.ko;
        return h(
          'label',
          { class: `rating-option${disabled ? ' disabled' : ''}`, title: disabled ? 'Knock-out-Controls können nicht als N/A markiert werden.' : o.title },
          h('input', {
            type: 'radio',
            name,
            value: String(o.value),
            checked: state.answers[control.id] === o.value,
            disabled,
            onChange: () => {
              state.answers[control.id] = o.value;
              state.dirty = true;
              card.classList.add('answered');
              onChange();
            },
          }),
          h('span', { class: 'rating-score' }, o.short),
          h('span', { class: 'rating-label' }, o.label),
        );
      }),
    ),
    control.ko ? h('p', { class: 'hint' }, 'Knock-out-Control: Ein Score von 0 schliesst eine Zertifizierung aus. N/A ist nicht möglich.') : null,
  );
  return card;
}

// ---------------------------------------------------------------------------
// Schritt 5: Resultat

function renderResult() {
  const result = evaluate(data, state.selected, state.answers);
  const c = state.company;
  const companyLine = [c.industry, c.size ? `${c.size} Mitarbeitende` : '', c.contact ? `Ansprechperson: ${c.contact}` : '']
    .filter(Boolean)
    .join(' · ');
  const missing = requiredDomains.filter((d) => !state.selected.includes(d.id));

  return h(
    'section',
    { class: 'view view-result' },
    h('p', { class: 'eyebrow' }, `Selbstbewertung vom ${formatDate(c.date) || formatDate(today())} · ACP-Framework ${data.version}`),
    h('h1', { tabindex: '-1' }, c.name ? `Resultat für ${c.name}` : 'Ihr Resultat'),
    companyLine ? h('p', { class: 'company-line' }, companyLine) : null,
    privacyNotice('result'),
    result.full
      ? null
      : h(
          'div',
          { class: 'alert alert-info' },
          h('strong', {}, 'Teilbewertung. '),
          `Nicht bewertet: ${missing.map((d) => `${d.id}. ${d.name}`).join(', ')}. ` +
            'Der Score bezieht sich nur auf die gewählten Domänen und ist nicht mit einem vollständigen ACP-Assessment vergleichbar.',
        ),
    scoreHero(result),
    plausibilityNote(result),
    improvementSection(result),
    domainChart(result),
    koSection(result),
    distributionSection(result),
    result.full ? readiness(result) : null,
    standardsSection(result),
    h(
      'section',
      { class: 'card', 'aria-labelledby': 'use-title' },
      h('h2', { id: 'use-title' }, 'So nutzen Sie das Resultat'),
      h(
        'p',
        {},
        'Speichern Sie es als PDF und besprechen Sie es mit Ihrer Geschäftsleitung oder Ihren Kunden. Glaubwürdig wird es, wenn Sie dazu die Nachweise zeigen, die in der Bewertungshilfe unter «Zeigen lassen» stehen. ' +
          'Wiederholen Sie die Selbstbewertung später und vergleichen Sie die PDFs, um den Fortschritt zu sehen.',
      ),
      h(
        'p',
        {},
        'Mit «Antworten als Datei speichern» können Sie die Bewertung später wieder laden, etwa für die nächste Selbstbewertung oder für Ihren IT-Dienstleister. ' +
          'PDF und Datei zeigen auch Lücken: Behandeln Sie sie vertraulich und geben Sie sie nur an Personen weiter, die sie brauchen. Beides ist kein Nachweis.',
      ),
    ),
    h(
      'p',
      { class: 'note' },
      'Diese Selbstbewertung beruht auf Ihrer eigenen Einschätzung ohne Prüfung von Nachweisen. Sie ist eine Momentaufnahme und keine ACP-Zertifizierung. ' +
        'Offizielle ACP-Assessments führen autorisierte Assessoren durch; über die Zertifizierung entscheidet ausschliesslich Wechsler Information Solution.',
    ),
    h(
      'p',
      { class: 'contact-line' },
      'Fragen zu Ihrem Resultat oder zum ACP? ',
      h('a', { href: `mailto:${CONTACT_EMAIL}` }, CONTACT_EMAIL),
      ' · ',
      h('a', { href: 'unterstuetzung.html', target: '_blank', rel: 'noopener' }, 'Unterstützung und Richtpreise'),
    ),
    h(
      'div',
      { class: 'actions' },
      button('Drucken / als PDF speichern', () => window.print(), 'primary'),
      button('Antworten als Datei speichern', saveProgress),
      button('Antworten bearbeiten', () => goTo('questions')),
      button('Neue Selbstbewertung', () => {
        if (window.confirm('Alle Eingaben und das Resultat werden gelöscht. Fortfahren?')) {
          Object.assign(state, initialState());
          goTo('start');
        }
      }, 'ghost'),
    ),
    answersAppendix(result),
  );
}

// Nur im Ausdruck sichtbar: alle Antworten, damit das gesicherte PDF vollständig ist.
function answersAppendix(result) {
  const label = (answer) => {
    if (answer === NA) return 'N/A – Nicht anwendbar';
    const step = data.scale.find((s) => s.score === answer);
    return step ? `${step.score} – ${step.label}` : 'offen';
  };
  return h(
    'section',
    { class: 'print-only answers', 'aria-hidden': 'true' },
    h('h2', {}, 'Ihre Antworten'),
    result.domains.map((d) => [
      h('h3', {}, `${d.id}. ${d.name}`),
      h(
        'table',
        { class: 'answers-table' },
        h('tbody', {}, d.controls.map((c) => h('tr', {}, h('td', {}, c.id), h('td', {}, c.text), h('td', {}, label(state.answers[c.id]))))),
      ),
    ]),
  );
}

function scoreHero(result) {
  const marker = h('span', { class: 'scale-marker', 'aria-hidden': 'true' });
  marker.style.left = `${((result.overall ?? 0) / 3) * 100}%`;
  const segments = data.maturity.map((m) => {
    const seg = h('span', { class: `scale-seg${result.maturity && m.level === result.maturity.level ? ' current' : ''}` }, h('span', {}, `L${m.level}`));
    seg.style.flexBasis = `${((m.max - m.min + 0.01) / 3) * 100}%`;
    return seg;
  });
  return h(
    'div',
    { class: 'card score-hero' },
    h(
      'div',
      { class: 'score-main' },
      h('p', { class: 'score-label' }, result.full ? 'ACP-Gesamtscore' : 'Score der gewählten Domänen'),
      h('p', { class: 'score-value' }, fmt(result.overall), h('span', { class: 'score-max' }, ' / 3.00')),
    ),
    h(
      'div',
      { class: 'score-maturity' },
      h('p', { class: 'score-label' }, 'Reifegrad (Selbsteinschätzung)'),
      h('p', { class: 'maturity-value' }, result.maturity ? `Level ${result.maturity.level} – ${result.maturity.name}` : '–'),
      h('div', { class: 'maturity-scale' }, h('div', { class: 'scale-track' }, segments, marker)),
      // Jede Stufe bleibt zusammen; umgebrochen wird nur nach einem Trennpunkt (geschütztes Leerzeichen davor).
      h(
        'p',
        { class: 'hint' },
        data.maturity.map((m, i) => [i ? '\u00a0· ' : null, h('span', { class: 'nowrap' }, `L${m.level} ${m.name} ab ${m.min.toFixed(2)}`)]),
      ),
    ),
  );
}

// Ohne Prüfung von Nachweisen ist Score 3 schnell vergeben. Ab Level 4 lädt das Resultat zum zweiten Blick ein.
function plausibilityNote(result) {
  if (!result.maturity || result.maturity.level < 4) return null;
  return h(
    'div',
    { class: 'alert alert-info' },
    h('strong', {}, 'Ein hohes Ergebnis verdient einen zweiten Blick. '),
    'Können Sie für die Knock-out-Controls die Nachweise zeigen, die in der Bewertungshilfe unter «Zeigen lassen» stehen? ' +
      'Lassen Sie das Resultat von einer Person gegenlesen, die nicht selbst für die Umsetzung verantwortlich ist. ' +
      'Gegenüber Dritten belastbar wird es erst mit einem ACP-Assessment, bei dem die Nachweise geprüft werden.',
  );
}

function readiness(result) {
  return h(
    'section',
    { class: 'card readiness', 'aria-labelledby': 'readiness-title' },
    h('h2', { id: 'readiness-title' }, 'Zertifizierungsreife (Indikation)'),
    h(
      'p',
      { class: result.allChecksMet ? 'verdict verdict-good' : 'verdict verdict-bad' },
      result.allChecksMet
        ? 'Nach Ihrer Selbsteinschätzung erfüllen Sie die Mindestanforderungen für eine ACP-Zertifizierung.'
        : 'Nach Ihrer Selbsteinschätzung sind noch nicht alle Mindestanforderungen für eine ACP-Zertifizierung erfüllt.',
    ),
    h(
      'ul',
      { class: 'checks' },
      result.checks.map((check) =>
        h(
          'li',
          { class: check.met ? 'met' : 'unmet' },
          h('span', { class: 'check-icon', 'aria-hidden': 'true' }, check.met ? '✓' : '✗'),
          h('span', { class: 'visually-hidden' }, check.met ? 'Erfüllt: ' : 'Nicht erfüllt: '),
          h('span', {}, check.label, check.detail?.length ? h('span', { class: 'check-detail' }, check.detail.join(' · ')) : null),
        ),
      ),
    ),
    naList(result),
    h('p', { class: 'hint' }, 'Zusätzlich verlangt eine Zertifizierung, dass jede Bewertung mit dokumentierten Nachweisen belegt ist.'),
  );
}

// Nicht anwendbare Controls offen ausweisen: Sie zählen nicht zum Score und müssen im Assessment begründet sein.
function naList(result) {
  const na = result.naControls;
  if (!na.length) return null;
  return [
    h(
      'p',
      { class: 'hint na-note' },
      h('strong', {}, `Als nicht anwendbar markiert: ${na.length} ${na.length === 1 ? 'Control' : 'Controls'}. `),
      'Sie zählen nicht zum Score. In einem ACP-Assessment muss jedes N/A begründet sein und vom Assessor akzeptiert werden.',
    ),
    h(
      'ul',
      { class: 'control-list' },
      na.map((c) =>
        h(
          'li',
          {},
          scoreChip(NA),
          h('span', { class: 'control-id' }, c.id),
          h('span', {}, c.text, h('span', { class: 'control-domain' }, `${c.domainId}. ${c.domainName}`)),
        ),
      ),
    ),
  ];
}

function domainChart(result) {
  const threshold = data.criticalThreshold;
  return h(
    'section',
    { class: 'card', 'aria-labelledby': 'domains-title' },
    h('h2', { id: 'domains-title' }, 'Scores pro Domäne'),
    h(
      'p',
      { class: 'hint legend' },
      h('span', { class: 'legend-item' }, h('span', { class: 'swatch good' }), `ab ${threshold.toFixed(2)}`),
      h('span', { class: 'legend-item' }, h('span', { class: 'swatch warn' }), `unter ${threshold.toFixed(2)}`),
      h('span', { class: 'legend-item' }, h('span', { class: 'swatch bad' }), `kritische Domäne unter ${threshold.toFixed(2)}`),
      h('span', { class: 'legend-item' }, h('span', { class: 'swatch-line' }), `Schwelle ${threshold.toFixed(2)}`),
    ),
    h(
      'ul',
      { class: 'bars' },
      result.domains.map((d) => {
        const status = d.score === null ? 'none' : d.score >= threshold ? 'good' : d.critical ? 'bad' : 'warn';
        const fill = h('span', { class: `bar-fill ${status}` });
        fill.style.width = `${((d.score ?? 0) / 3) * 100}%`;
        const tick = h('span', { class: 'bar-threshold', 'aria-hidden': 'true' });
        tick.style.left = `${(threshold / 3) * 100}%`;
        return h(
          'li',
          { class: 'bar-row' },
          h('span', { class: 'bar-label' }, `${d.id}. ${d.name}`, d.critical ? h('span', { class: 'critical-mark', title: 'kritische Domäne' }, ' · kritisch') : null),
          h('span', { class: 'bar-track' }, fill, tick),
          h('span', { class: 'bar-value' }, d.score === null ? 'N/A' : fmt(d.score)),
          h(
            'span',
            { class: 'bar-level' },
            d.maturity ? `L${d.maturity.level} ${d.maturity.name}` : 'alle Controls N/A',
            d.maturity && d.na ? h('span', { class: 'bar-na' }, `${d.na} von ${d.total} Controls N/A`) : null,
          ),
        );
      }),
    ),
  );
}

function scoreChip(answer) {
  if (answer === NA) return h('span', { class: 'chip chip-na' }, 'N/A');
  return h('span', { class: `chip chip-${answer}` }, String(answer));
}

function koSection(result) {
  if (!result.koControls.length) return null;
  return h(
    'section',
    { class: 'card', 'aria-labelledby': 'ko-title' },
    h('h2', { id: 'ko-title' }, 'Knock-out-Controls'),
    h('p', { class: 'hint' }, 'Ein Score von 0 bei einem dieser Controls schliesst eine Zertifizierung aus, unabhängig vom Gesamtscore.'),
    h(
      'ul',
      { class: 'control-list' },
      result.koControls.map((c) =>
        h('li', { class: c.answer === 0 ? 'flag' : '' }, scoreChip(c.answer), h('span', { class: 'control-id' }, c.id), h('span', {}, c.text)),
      ),
    ),
  );
}

function improvementSection(result) {
  return h(
    'section',
    { class: 'card next-steps', 'aria-labelledby': 'improve-title' },
    h('h2', { id: 'improve-title' }, 'Ihre wichtigsten nächsten Schritte'),
    result.improvements.length
      ? [
          h('p', { class: 'hint keep-with-next' }, 'Controls mit Score 0 oder 1, sortiert nach Dringlichkeit: Knock-out-Controls mit 0 zuerst, dann tiefster Score, kritische Domänen vor den übrigen.'),
          limitedList(result.improvements, 'mit Score 0 oder 1'),
        ]
      : noGaps(result),
  );
}

// Ohne Lücken mit Score 0 oder 1 zeigt das Resultat trotzdem, wie es weitergeht.
function noGaps(result) {
  return [
    result.nextLevel.length
      ? [
          h('p', { class: 'keep-with-next' }, 'Kein Control mit Score 0 oder 1. Der nächste Schritt sind die Controls mit Score 2: Sie sind umgesetzt, werden aber noch nicht regelmässig überprüft und verbessert (Score 3).'),
          limitedList(result.nextLevel, 'mit Score 2'),
        ]
      : h('p', {}, 'Alle bewerteten Controls haben Score 3. Jetzt geht es darum, dieses Niveau zu halten und belegen zu können.'),
    koEvidence(result),
    h('p', { class: 'hint' }, 'Wiederholen Sie die Selbstbewertung in zwölf Monaten oder früher nach grösseren Änderungen, etwa bei einem neuen IT-Dienstleister oder neuen Cloud-Diensten.'),
  ];
}

// Höchstens MAX_IMPROVEMENTS Controls, dazu die Anzahl der weiteren.
function limitedList(controls, restLabel) {
  const top = controls.slice(0, MAX_IMPROVEMENTS);
  const rest = controls.length - top.length;
  return [
    h(
      'ol',
      { class: 'control-list' },
      top.map((c) =>
        h(
          'li',
          {},
          scoreChip(c.answer),
          h('span', { class: 'control-id' }, c.id),
          h('span', {}, c.text, h('span', { class: 'control-domain' }, `${c.domainId}. ${c.domainName}`)),
          c.ko ? badge('Knock-out', 'ko') : null,
        ),
      ),
    ),
    rest > 0 ? h('p', { class: 'hint' }, `Dazu ${rest} weitere ${rest === 1 ? 'Control' : 'Controls'} ${restLabel}.`) : null,
  ];
}

// Nachweise zu den Knock-out-Controls aus der Bewertungshilfe («Zeigen lassen»).
function koEvidence(result) {
  const ko = result.koControls.filter((c) => c.guidance?.show);
  if (!ko.length) return null;
  return [
    h('h3', { class: 'subhead' }, 'Diese Nachweise sollten Sie zuerst zeigen können'),
    h('p', { class: 'hint keep-with-next' }, 'In einem ACP-Assessment schliesst schon ein Knock-out-Control mit Score 0 die Zertifizierung aus. Typische Nachweise aus der Bewertungshilfe:'),
    h(
      'ul',
      { class: 'control-list' },
      ko.map((c) =>
        h(
          'li',
          {},
          scoreChip(c.answer),
          h('span', { class: 'control-id' }, c.id),
          h('span', {}, c.text, h('span', { class: 'control-domain' }, `Zeigen lassen: ${c.guidance.show}`)),
        ),
      ),
    ),
  ];
}

// Bezug zu Standards: eine Karte mit Umschalter. Im Ausdruck erscheinen alle Ansichten.
function standardsSection(result) {
  const views = evaluateStandards(data, state.selected, state.answers);
  if (!views.some((v) => v.id === state.standardsView)) state.standardsView = views[0].id;
  const tabs = views.map((v) =>
    h(
      'button',
      {
        type: 'button',
        role: 'tab',
        class: 'std-tab',
        id: `std-tab-${v.id}`,
        'aria-controls': `std-panel-${v.id}`,
        'data-view': v.id,
        onClick: () => select(v.id),
      },
      v.tab,
    ),
  );
  const panels = views.map(standardsPanel);

  function select(id, focus = false) {
    state.standardsView = id;
    for (const tab of tabs) {
      const active = tab.dataset.view === id;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus();
    }
    for (const panel of panels) panel.hidden = panel.dataset.view !== id;
  }

  function onKeydown(event) {
    const index = views.findIndex((v) => v.id === state.standardsView);
    const next = {
      ArrowRight: (index + 1) % views.length,
      ArrowLeft: (index - 1 + views.length) % views.length,
      Home: 0,
      End: views.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(views[next].id, true);
  }

  select(state.standardsView);
  return h(
    'section',
    { class: 'card standards', 'aria-labelledby': 'standards-title' },
    h('h2', { id: 'standards-title' }, 'Ihr Resultat im Bezug zu Standards'),
    h(
      'p',
      { class: 'hint' },
      'Jedes ACP-Control ist im Control-Mapping des Frameworks den Anforderungen anerkannter Standards zugeordnet. ' +
        'Pro Anforderung sehen Sie, wie viele der zugeordneten ACP-Controls Sie mit Score 2 oder höher bewertet haben. ',
      h('span', { class: 'screen-only' }, 'Ein Klick auf eine Zeile zeigt die Controls.'),
    ),
    h('div', { class: 'std-tabs', role: 'tablist', 'aria-label': 'Standard wählen', onKeydown }, tabs),
    panels,
    result.full ? null : h('p', { class: 'hint' }, 'Teilbewertung: Gezählt werden nur Controls der gewählten Domänen.'),
    h(
      'p',
      { class: 'hint' },
      views.some((v) => v.requiresDomain)
        ? 'Die Zuordnung zeigt thematische Bezüge. Sie ist keine Prüfung der Konformität mit NIS2, keine ISO/IEC-27001- oder ISO/IEC-42001-Zertifizierung und keine Konformität mit dem NIST CSF oder dem NIST AI RMF. '
        : 'Die Zuordnung zeigt thematische Bezüge. Sie ist keine Prüfung der Konformität mit NIS2, keine ISO/IEC-27001-Zertifizierung und keine Konformität mit dem NIST CSF. ',
      h('a', { href: data.mappingUrl, target: '_blank', rel: 'noopener' }, 'Control-Mapping im ACP-Framework (Englisch)'),
    ),
  );
}

function standardsPanel(view) {
  return h(
    'div',
    { class: 'std-panel', role: 'tabpanel', id: `std-panel-${view.id}`, 'aria-labelledby': `std-tab-${view.id}`, 'data-view': view.id },
    h('h3', { class: 'std-title' }, view.name),
    h('p', { class: 'hint' }, view.intro),
    h('ul', { class: 'std-rows' }, view.rows.map(standardsRow)),
    view.source
      ? h(
          'p',
          { class: 'hint' },
          'Quelle: ',
          h('a', { href: view.source.url, target: '_blank', rel: 'noopener' }, view.source.text),
          `. ${view.source.note}`,
        )
      : null,
  );
}

function standardsRow(row) {
  const fill = h('span', { class: 'std-fill' });
  fill.style.width = `${row.scored ? (row.implemented / row.scored) * 100 : 0}%`;
  let value = `${row.implemented} von ${row.scored} umgesetzt`;
  if (!row.controls.length) value = 'kein ACP-Control';
  else if (!row.items.length) value = 'nicht bewertet';
  else if (!row.scored) value = 'nicht anwendbar';

  let details;
  if (row.items.length) {
    details = h(
      'ul',
      { class: 'control-list std-controls' },
      row.items.map((c) =>
        h(
          'li',
          {},
          c.answer === undefined ? h('span', { class: 'chip' }, '–') : scoreChip(c.answer),
          h('span', { class: 'control-id' }, c.id),
          h('span', {}, c.text),
        ),
      ),
    );
  }
  const omitted = row.notSelected
    ? h('p', { class: 'hint' }, `${row.notSelected} ${row.notSelected === 1 ? 'zugeordnetes Control liegt' : 'zugeordnete Controls liegen'} in nicht gewählten Domänen.`)
    : null;

  return h(
    'li',
    { class: 'std-row' },
    h(
      'details',
      {},
      h(
        'summary',
        {},
        h('span', { class: 'std-ref' }, row.ref),
        h('span', { class: 'std-label' }, row.label, row.note ? h('span', { class: 'std-note' }, row.note) : null),
        h('span', { class: 'std-track', 'aria-hidden': 'true' }, fill),
        h('span', { class: 'std-value' }, value),
      ),
      details,
      omitted,
    ),
  );
}

function distributionSection(result) {
  const labels = [...data.scale.map((s) => ({ key: s.score, label: s.label })), { key: NA, label: 'Nicht anwendbar' }];
  return h(
    'section',
    { class: 'card', 'aria-labelledby': 'dist-title' },
    h('h2', { id: 'dist-title' }, 'Verteilung Ihrer Bewertungen'),
    h(
      'ul',
      { class: 'stats' },
      labels.map((l) =>
        h('li', { class: `stat stat-${l.key}` }, h('span', { class: 'stat-value' }, String(result.distribution[l.key])), h('span', { class: 'stat-label' }, `${l.key === NA ? 'N/A' : l.key} – ${l.label}`)),
      ),
    ),
  );
}

// ---------------------------------------------------------------------------
// Zwischenstand als Datei speichern und laden (nur lokal, siehe savefile.js)

function saveProgress() {
  const file = createSaveFile(data, state, today());
  const blob = new Blob([`${JSON.stringify(file, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: saveFileName(state.company, today()), hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  state.dirty = false;
}

const fileInput = h('input', {
  type: 'file',
  accept: '.json,application/json',
  hidden: true,
  'aria-hidden': 'true',
  tabindex: '-1',
  onChange: async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      window.alert('Diese Datei ist zu gross für einen gespeicherten Zwischenstand der ACP-Selbstbewertung.');
      return;
    }
    let text;
    try {
      text = await file.text();
    } catch {
      window.alert('Die Datei konnte nicht gelesen werden.');
      return;
    }
    const loaded = parseSaveFile(text, data, { industries: INDUSTRIES, sizes: SIZES });
    if (!loaded.ok) {
      window.alert(loaded.error);
      return;
    }
    if (state.dirty && !window.confirm('Ihre aktuellen Eingaben werden durch die geladene Bewertung ersetzt. Fortfahren?')) return;
    applyLoaded(loaded);
  },
});
document.body.append(fileInput);

function applyLoaded(loaded) {
  Object.assign(state, initialState(), { company: loaded.company, selected: loaded.selected, answers: loaded.answers });
  const domains = selectedDomains();
  const results = domains.map((d) => domainResult(d, state.answers));
  const total = results.reduce((s, r) => s + r.total, 0);
  const done = results.reduce((s, r) => s + r.total - r.open, 0);
  const firstOpen = results.findIndex((r) => r.open > 0);
  state.domainIndex = Math.max(firstOpen, 0);

  const saved = loaded.savedAt ? ` (gespeichert am ${formatDate(loaded.savedAt)})` : '';
  const notice = [`Bewertung geladen${saved}: ${done} von ${total} Controls bewertet.`];
  if (loaded.framework !== data.version) {
    notice.push(
      `Die Datei stammt aus dem ACP-Framework ${loaded.framework || 'unbekannter Version'}, die App verwendet Version ${data.version}. ` +
        'Prüfen Sie Ihre Antworten, weil sich Controls und Leitfragen geändert haben können.',
    );
  }
  if (loaded.ignored) {
    notice.push(
      loaded.ignored === 1
        ? 'Nicht übernommen: 1 Angabe, die nicht zu dieser Version passt oder ungültig ist.'
        : `Nicht übernommen: ${loaded.ignored} Angaben, die nicht zu dieser Version passen oder ungültig sind.`,
    );
  }
  if (state.company.date && state.company.date !== today()) {
    notice.push(
      `Datum der Selbstbewertung: ${formatDate(state.company.date)}. Wenn Sie die Bewertung jetzt aktualisieren, passen Sie das Datum unter «Firmendaten» an.`,
    );
  }
  state.loadNotice = notice;

  if (domains.length) goTo('questions');
  else {
    state.loadNotice = null;
    goTo('domains');
  }
}

// ---------------------------------------------------------------------------
// Start

window.addEventListener('beforeunload', (event) => {
  if (state.dirty) {
    event.preventDefault();
    event.returnValue = '';
  }
});

document.getElementById('framework-version').textContent = typo(
  `ACP-Framework ${data.version} · Stand ${data.sourceCommit}${data.sourceDate ? ` (${formatDate(data.sourceDate)})` : ''}`,
);

render();
