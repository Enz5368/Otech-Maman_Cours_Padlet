/* Padlets use the existing teacher session; public readers receive scoped server grants. */
window.Padlets = (() => {
  'use strict';
  let board = null, publicSlug = null, drawVersion = 0, dragId = null;
  let pdfRendererPromise = null;
  const responsiveWalls = new Map();
  window.addEventListener('resize', () => {
    for (const [element, redraw] of responsiveWalls) { if (element.isConnected) redraw(); else responsiveWalls.delete(element); }
  });
  const names = { text: 'Texte', image: 'Image', audio: 'Audio', video: 'Vidéo', docx: 'Word', pdf: 'PDF', link: 'Lien', file: 'Fichier' };
  const layouts = [['masonry', 'Mosaïque'], ['grid', 'Grille'], ['columns', 'Colonnes'], ['vertical', 'Fil vertical'], ['horizontal', 'Mur horizontal']];
  const cardColors = { sand: '#fff1c9', sky: '#d9f0fc', mint: '#dcf5df', rose: '#fce0e8', lilac: '#eee3fa' };
  const defaults = () => ({ columns: 0, card_size: 'medium', spacing: 'comfortable', font: 'serif', card_theme: 'white',
    layout_settings: {},
    card_corners: 'rounded', accent_color: '#751c32', title_color: '#4b1726', background_color: null,
    background_file_id: null, background_fit: 'cover', background_overlay: 15,
    sections: [{ id: 'section-1', title: 'Pour commencer' }, { id: 'section-2', title: 'À découvrir' }, { id: 'section-3', title: 'À vous de jouer' }] });
  const appearanceOf = item => ({ ...defaults(), ...item.appearance });
  const dimensionsOf = item => {
    const a = appearanceOf(item);
    return a.layout_settings[item.layout] || { columns: ['grid', 'masonry'].includes(item.layout) ? a.columns : item.layout === 'vertical' ? 1 : item.layout === 'columns' ? a.sections.length : 0,
      rows: item.layout === 'horizontal' ? 1 : 0 };
  };
  const layoutDescriptions = {
    masonry: 'Les cartes ont des hauteurs différentes, comme un mur de photos.',
    grid: 'Les cartes sont rangées dans des cases alignées.',
    columns: 'Vous créez des rubriques et vous rangez les cartes dans chacune.',
    vertical: 'La lecture se fait vers le bas, dans une ou plusieurs colonnes.',
    horizontal: 'La lecture se fait vers la droite, dans une ou plusieurs lignes.',
  };
  const fold = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const api = (path, method = 'GET', body) => ServerAPI.request(path, {
    method, ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
  });
  const base = id => `/padlets/${encodeURIComponent(id)}`;
  const publicBase = () => `/public/padlets/${encodeURIComponent(publicSlug)}`;
  const node = (tag, text, cls) => {
    const element = document.createElement(tag);
    if (text !== null && text !== undefined) element.textContent = text;
    if (cls) element.className = cls;
    return element;
  };
  const button = (text, action, cls = 'btn') => {
    const result = node('button', text, cls); result.type = 'button';
    result.addEventListener('click', () => Promise.resolve().then(() => action(result)).catch(error => toast(message(error))));
    return result;
  };
  const row = (...children) => { const result = node('div', null, 'row wrap'); result.append(...children); return result; };
  const message = error => Array.isArray(error?.payload?.detail)
    ? error.payload.detail.map(item => item.msg?.replace(/^Value error, /, '') || 'Vérifiez les champs du formulaire.').join(' ')
    : error instanceof TypeError ? 'Connexion impossible. Vérifiez votre accès Internet et réessayez.'
    : typeof error?.message === 'string' ? error.message : 'Connexion impossible. Réessayez.';
  const link = b => new URL(`/padlet/${b.slug}`, location.origin).href;
  const safeUrl = (value, local = false) => {
    if (!value) return '';
    try { const url = new URL(value, location.origin); return ['http:', 'https:'].includes(url.protocol) &&
      !url.username && !url.password && (!local || url.origin === location.origin) ? url.href : ''; } catch { return ''; }
  };
  async function busy(trigger, action) {
    trigger.disabled = true;
    try { return await action(); } finally { trigger.disabled = false; }
  }
  function errorBox(parent, error, retry) {
    const box = node('section', null, 'padlet-state'); box.setAttribute('role', 'alert');
    box.append(node('h2', 'Impossible de charger le Padlet'), node('p', message(error)));
    if (retry) box.append(button('Réessayer', retry));
    if (parent.id === 'padletPublic') box.append(button('Quitter', () => location.assign('/')));
    parent.replaceChildren(box);
  }
  async function home() {
    const version = ++drawVersion;
    const content = document.querySelector('#content');
    content.replaceChildren(node('p', 'Chargement des Padlets…', 'padlet-state'));
    if (!usesServerStorage()) {
      content.replaceChildren(node('section', 'Connectez-vous à votre espace professeur pour créer et partager vos Padlets.', 'padlet-state'));
      return;
    }
    try {
      const items = await api('/padlets');
      if (version !== drawVersion || currentView !== 'padlets') return;
      const selected = new URLSearchParams(location.search).get('padlet');
      if (selected && items.some(item => item.id === selected)) return edit(selected);
      const head = node('section', null, 'padlet-heading');
      head.append(node('div', null), button('Créer un Padlet', () => settings(), 'btn primary'));
      head.firstChild.append(node('h2', 'Des ressources à retrouver à tout moment'),
        node('p', 'Créez un mur, ajoutez vos documents et partagez un seul lien avec vos élèves.'),
        node('p', 'Pour commencer, cliquez sur « Créer un Padlet ». Pour un mur existant : « Modifier » ouvre votre espace de préparation, « Partager » donne le lien à transmettre, et « Dupliquer » crée une copie privée à modifier sans toucher à l’original.', 'padlet-beginner-help'));
      const grid = node('div', null, 'padlet-library');
      for (const item of items) {
        const card = node('article', null, 'padlet-library-card'); card.dataset.background = item.background;
        card.append(node('span', item.is_archived ? 'Archivé' : item.is_published ? 'Publié' : 'Brouillon', 'padlet-status'),
          node('h3', item.title), node('p', item.description || 'Votre mur de ressources'),
          node('p', `${layouts.find(([value]) => value === item.layout)?.[1] || 'Fil vertical'} · ${item.visibility === 'password' ? 'Avec mot de passe' : 'Public avec lien'}`, 'small'));
        card.append(row(button('Modifier', () => edit(item.id), 'btn primary'),
          button('Partager', () => share(item)), button('Dupliquer', trigger => busy(trigger, async () => {
            const duplicate = await api(`${base(item.id)}/duplicate`, 'POST'); await edit(duplicate.id);
          }))));
        grid.append(card);
      }
      if (!items.length) grid.append(node('p', 'Votre premier Padlet commence ici. Cliquez sur « Créer un Padlet ».', 'padlet-state'));
      content.replaceChildren(head, grid);
    } catch (error) { if (version === drawVersion) errorBox(content, error, home); }
  }
  function field(form, labelText, name, value = '', type = 'text', required = false, maxLength = 200) {
    const label = node('label', null, 'padlet-field'); label.append(node('span', labelText));
    const input = node(type === 'textarea' ? 'textarea' : 'input');
    if (type !== 'textarea') input.type = type;
    input.name = name; input.value = value || ''; input.required = required; input.maxLength = maxLength; input.setAttribute('aria-label', labelText);
    if (type === 'textarea') input.rows = 4;
    label.append(input); form.append(label); return input;
  }
  function select(form, labelText, name, choices, value) {
    const label = node('label', null, 'padlet-field'); label.append(node('span', labelText));
    const input = node('select'); input.name = name; input.setAttribute('aria-label', labelText);
    for (const [val, title] of choices) { const option = node('option', title); option.value = val; input.append(option); }
    input.value = value; label.append(input); form.append(label); return input;
  }
  function helpField(input, text) {
    const help = node('span', text, 'padlet-field-help'); help.id = `padlet-help-${crypto.randomUUID()}`;
    input.setAttribute('aria-describedby', help.id); input.parentElement.append(help); return help;
  }
  function explainButton(control, text) {
    const group = node('div', null, 'padlet-action-explained'), help = node('p', text);
    help.id = `padlet-action-${crypto.randomUUID()}`; control.setAttribute('aria-describedby', help.id);
    control.replaceWith(group); group.append(control, help);
  }
  function dialog(title) {
    const result = node('dialog', null, 'padlet-dialog'); result.append(node('h2', title));
    const form = node('form', null, 'padlet-form'); result.append(form);
    let dirty = false;
    form.addEventListener('input', () => { dirty = true; result.dataset.dirty = 'true'; });
    result.addEventListener('cancel', event => {
      if ((dirty || result.dataset.dirty === 'true') && !confirm('Fermer sans enregistrer vos modifications ?')) event.preventDefault();
    });
    result.addEventListener('close', () => result.remove(), { once: true });
    document.body.append(result); result.showModal(); return { dialog: result, form };
  }
  function boardPayload(item, extra = {}) {
    const keys = ['title', 'slug', 'description', 'layout', 'visibility', 'background', 'appearance', 'is_published', 'is_archived', 'lesson_id', 'revision'];
    return { ...Object.fromEntries(keys.map(key => [key, item[key]])), ...extra };
  }
  function settings(item = null, lessonId = null) {
    if (!requireLogin()) return;
    if (!usesServerStorage()) return toast('Connectez-vous à votre compte pour partager un Padlet.');
    const ui = dialog(item ? 'Réglages du Padlet' : 'Créer un Padlet');
    const title = field(ui.form, 'Titre', 'title', item?.title, 'text', true);
    helpField(title, 'Écrivez le nom de votre mur. C’est le grand titre que les élèves verront.');
    const slug = field(ui.form, 'Lien du Padlet', 'slug', item?.slug, 'text', true, 100);
    slug.minLength = 6; slug.pattern = '[a-z0-9]+(-[a-z0-9]+)*';
    helpField(slug, 'Ce nom sert à fabriquer l’adresse de votre Padlet. Il se remplit pour vous : vous pouvez le laisser tel quel.');
    let customSlug = Boolean(item); const suffix = crypto.randomUUID().slice(0, 8);
    slug.addEventListener('input', () => { customSlug = true; });
    title.addEventListener('input', () => { if (!customSlug) slug.value = `${slugify(title.value).slice(0, 70) || 'padlet'}-${suffix}`; });
    field(ui.form, 'Description (facultatif)', 'description', item?.description, 'textarea', false, 5000);
    select(ui.form, 'Disposition', 'layout', layouts, item?.layout || 'masonry');
    const visibility = select(ui.form, 'Accès des élèves', 'visibility', [['public', 'Public avec lien'], ['password', 'Protégé par mot de passe']], item?.visibility || 'public');
    helpField(visibility, 'Avec « Public avec lien », toute personne ayant le lien peut lire le mur. Avec un mot de passe, elle doit aussi saisir le code que vous lui donnez.');
    const password = field(ui.form, item?.has_password ? 'Nouveau mot de passe (laisser vide pour conserver)' : 'Mot de passe (6 caractères minimum)', 'password', '', 'password', false, 128);
    password.minLength = 6; password.autocomplete = 'new-password';
    helpField(password, 'Choisissez un code d’au moins 6 caractères à transmettre à vos élèves. Gardez votre mot de passe professeur pour vous.');
    const sync = () => { password.parentElement.hidden = visibility.value !== 'password'; password.required = visibility.value === 'password' && !item?.has_password; };
    visibility.addEventListener('change', sync); sync();
    select(ui.form, 'Fond du mur', 'background', [['paper', 'Papier clair'], ['wine', 'Bordeaux'], ['sea', 'Bleu lagon'], ['sage', 'Vert sauge']], item?.background || 'paper');
    const error = node('p', '', 'padlet-error'); error.setAttribute('role', 'alert');
    const save = node('button', item ? 'Enregistrer' : 'Créer le Padlet', 'btn primary'); save.type = 'submit';
    ui.form.append(error, row(save, button('Annuler', () => ui.dialog.close())));
    ui.form.addEventListener('submit', async event => {
      event.preventDefault(); error.textContent = '';
      await busy(save, async () => {
        try {
          const values = Object.fromEntries(new FormData(ui.form));
          if (!values.password || values.visibility !== 'password') delete values.password;
          const payload = { ...(item ? boardPayload(item) : { lesson_id: lessonId }), ...values };
          const saved = await api(item ? base(item.id) : '/padlets', item ? 'PUT' : 'POST', payload);
          ui.dialog.close(); currentView = 'padlets'; await edit(saved.id);
        } catch (cause) { error.textContent = message(cause); }
      });
    });
  }
  function customize(item) {
    const ui = dialog('Personnaliser le Padlet'); ui.dialog.classList.add('padlet-appearance-dialog');
    const savedPosition = position(), original = appearanceOf(item);
    let layout = item.layout, sections = structuredClone(original.sections), imageId = original.background_file_id;
    const dimensions = Object.fromEntries(layouts.map(([key]) => [key, { ...dimensionsOf({ ...item, layout: key }) }]));
    let localImage = null, originalImage = null, selectedFile = null, uploadedFile = null;
    const imageRequest = new AbortController();
    const split = node('div', null, 'padlet-appearance-split'), controls = node('div', null, 'padlet-appearance-controls');
    const preview = node('aside', null, 'padlet-appearance-preview'); preview.setAttribute('aria-label', 'Aperçu du Padlet');
    split.append(controls, preview); ui.form.append(split);
    const picker = node('fieldset', null, 'padlet-layout-picker'); picker.append(node('legend', 'Disposition'));
    const choices = node('div'); picker.append(choices); controls.append(picker);
    for (const [value, label] of layouts) {
      const choice = button(label, () => {
        rememberDimensions(); layout = value;
        columns.value = String(value === 'columns' ? sections.length : dimensions[value].columns);
        rows.value = String(dimensions[value].rows); sync();
      }); choice.dataset.layout = value; choice.setAttribute('aria-label', label);
      const sketch = node('span', null, `padlet-layout-sketch ${value}`); sketch.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 6; i++) sketch.append(node('i'));
      choice.prepend(sketch); choices.append(choice);
    }
    const layoutNote = node('p', '', 'padlet-layout-note'); controls.append(layoutNote);
    const columns = select(controls, 'Nombre de colonnes', 'columns', [['0', 'Automatique'], ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => [String(n), `${n} colonne${n > 1 ? 's' : ''}`])], String(dimensions[layout].columns));
    const columnHelp = helpField(columns, '');
    const rows = select(controls, 'Nombre de lignes', 'rows', [['0', 'Tout afficher sur une même page'], ...Array.from({ length: 20 }, (_, i) => [String(i + 1), `${i + 1} ligne${i ? 's' : ''}`])], String(dimensions[layout].rows));
    const rowHelp = helpField(rows, '');
    const dimensionsSummary = node('p', '', 'padlet-dimensions-summary'); dimensionsSummary.setAttribute('aria-live', 'polite'); controls.append(dimensionsSummary);
    const size = select(controls, 'Taille des cartes', 'card_size', [['small', 'Petites'], ['medium', 'Moyennes'], ['large', 'Grandes']], original.card_size);
    helpField(size, 'Une carte est un cadre qui contient votre document. « Grandes » agrandit les cadres ; « Petites » permet d’en voir plus à la fois.');
    const spacing = select(controls, 'Espacement', 'spacing', [['compact', 'Serré'], ['comfortable', 'Confortable'], ['airy', 'Aéré']], original.spacing);
    helpField(spacing, 'Choisissez la place laissée entre les cartes. Ce réglage ne change pas vos fichiers.');
    const backgroundHeading = node('h3', 'Choisir le fond du mur'); controls.append(backgroundHeading);
    const backgroundMode = select(controls, 'Type de fond', 'background_mode', [['preset', 'Fonds du cartable'], ['color', 'Ma couleur'], ['photo', 'Ma photo']], imageId ? 'photo' : original.background_color ? 'color' : 'preset');
    const preset = select(controls, 'Fond du cartable', 'background', [['paper', 'Papier clair'], ['wine', 'Bordeaux'], ['sea', 'Bleu lagon'], ['sage', 'Vert sauge']], item.background);
    helpField(backgroundMode, 'Le fond est l’image ou la couleur derrière vos cartes. Choisissez un fond proposé, une couleur, ou une photo de votre ordinateur.');
    helpField(preset, 'Cliquez sur le nom d’un fond pour le voir dans l’aperçu.');
    const color = field(controls, 'Couleur du fond', 'background_color', original.background_color || '#e4e9ed', 'color');
    helpField(color, 'Cliquez dans le rectangle coloré, choisissez une couleur, puis validez la petite fenêtre qui s’ouvre.');
    const photo = field(controls, 'Importer ma photo de fond', 'background_image', '', 'file'); photo.removeAttribute('maxlength'); photo.accept = '.png,.jpg,.jpeg,.gif,.webp';
    const photoNote = node('p', 'PNG, JPEG, GIF ou WebP, 8 Mo maximum. Votre photo reste protégée si le Padlet a un mot de passe.', 'small'); controls.append(photoNote);
    helpField(photo, 'Cliquez sur « Choisir un fichier », retrouvez votre photo dans la fenêtre qui s’ouvre, sélectionnez-la, puis cliquez sur « Ouvrir ».');
    const removePhoto = button('Retirer la photo', () => {
      imageId = null; selectedFile = null; photo.value = ''; if (localImage) URL.revokeObjectURL(localImage); localImage = null;
      backgroundMode.value = 'preset'; sync();
    }); controls.append(removePhoto);
    const fit = select(controls, 'Affichage de la photo', 'background_fit', [['cover', 'Remplir le mur'], ['tile', 'Répéter en motif']], original.background_fit);
    helpField(fit, '« Remplir » adapte la photo à l’écran et peut en couper les bords. « Répéter » affiche plusieurs petites copies de la photo.');
    const overlay = field(controls, 'Voile sur la photo (%)', 'background_overlay', String(original.background_overlay), 'range'); overlay.min = 0; overlay.max = 70;
    const overlayHelp = helpField(overlay, 'Déplacez le curseur vers la droite pour éclaircir la photo et mieux lire votre mur.');
    const styleHeading = node('h3', 'Choisir le style des cartes'); controls.append(styleHeading);
    const theme = select(controls, 'Couleurs des cartes', 'card_theme', [['white', 'Blanches'], ['pastel', 'Pastels variés'], ['dark', 'Sombres']], original.card_theme);
    helpField(theme, 'Cela change la couleur des cadres. Pour colorer une seule carte, utilisez son bouton « Modifier » après avoir fermé cette fenêtre.');
    const corners = select(controls, 'Coins des cartes', 'card_corners', [['rounded', 'Arrondis'], ['square', 'Droits']], original.card_corners);
    helpField(corners, 'Choisissez des coins arrondis ou des angles droits pour vos cadres.');
    const font = select(controls, 'Police', 'font', [['serif', 'Classique'], ['sans', 'Moderne']], original.font);
    helpField(font, 'La police est la forme des lettres. Comparez les deux écritures dans l’aperçu.');
    const accent = field(controls, 'Couleur des titres des cartes', 'accent_color', original.accent_color, 'color');
    const titleColor = field(controls, 'Couleur du titre du mur', 'title_color', original.title_color, 'color');
    helpField(accent, 'Cliquez sur ce rectangle pour choisir la couleur du titre de chaque document.');
    helpField(titleColor, 'Cliquez sur ce rectangle pour choisir la couleur du grand titre du Padlet.');
    const sectionEditor = node('section', null, 'padlet-section-editor'); sectionEditor.append(node('h3', 'Mes colonnes'));
    const sectionRows = node('div'); sectionEditor.append(sectionRows);
    const addSection = button('Ajouter une colonne', () => {
      if (sections.length >= 8) return;
      sections.push({ id: `section-${crypto.randomUUID().slice(0, 8)}`, title: 'Nouvelle colonne' }); drawSections(); sync();
    });
    sectionEditor.append(addSection, node('p', 'Jusqu’à 8 colonnes. Retirer une colonne replace ses cartes dans la première, sans les supprimer.', 'small')); controls.append(sectionEditor);
    function drawSections() {
      addSection.disabled = sections.length >= 8;
      if (layout === 'columns') columns.value = String(sections.length);
      sectionRows.replaceChildren();
      sections.forEach((section, index) => {
        const line = node('div', null, 'padlet-section-row');
        const input = field(line, `Nom de la colonne ${index + 1}`, `section_${section.id}`, section.title, 'text', false, 100);
        input.addEventListener('input', () => { section.title = input.value; });
        const up = button('Monter', () => { [sections[index - 1], sections[index]] = [sections[index], sections[index - 1]]; drawSections(); sync(); });
        up.setAttribute('aria-label', `Monter la colonne ${index + 1}`); up.disabled = index === 0;
        const down = button('Descendre', () => { [sections[index + 1], sections[index]] = [sections[index], sections[index + 1]]; drawSections(); sync(); });
        down.setAttribute('aria-label', `Descendre la colonne ${index + 1}`); down.disabled = index === sections.length - 1;
        const remove = button('Retirer', () => { sections.splice(index, 1); drawSections(); sync(); }); remove.disabled = sections.length === 1;
        remove.setAttribute('aria-label', `Retirer la colonne ${index + 1}`); line.append(up, down, remove); sectionRows.append(line);
      });
    }
    drawSections();
    const organisation = node('section'), backgroundPanel = node('section'), stylePanel = node('section');
    organisation.append(picker, layoutNote, columns.parentElement, rows.parentElement, dimensionsSummary, size.parentElement, spacing.parentElement, sectionEditor);
    backgroundPanel.append(backgroundHeading, backgroundMode.parentElement, preset.parentElement, color.parentElement, photo.parentElement, photoNote, removePhoto, fit.parentElement, overlay.parentElement);
    stylePanel.append(styleHeading, theme.parentElement, corners.parentElement, font.parentElement, accent.parentElement, titleColor.parentElement);
    const panels = [organisation, backgroundPanel, stylePanel], tabs = node('div', null, 'padlet-settings-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Étapes de personnalisation');
    const intro = node('p', 'Cliquez sur une étape pour voir ses réglages. Regardez le résultat dans l’aperçu, puis cliquez sur « Enregistrer l’apparence » quand il vous plaît.', 'padlet-beginner-help');
    function showPanel(index) {
      panels.forEach((panel, i) => { panel.hidden = i !== index; });
      [...tabs.children].forEach((tab, i) => { tab.setAttribute('aria-selected', String(i === index)); tab.tabIndex = i === index ? 0 : -1; });
    }
    ['1. Disposition', '2. Fond', '3. Cartes'].forEach((label, index) => {
      const tab = button(label, () => showPanel(index)); tab.setAttribute('role', 'tab');
      tab.id = `padlet-tab-${crypto.randomUUID()}`; panels[index].id = `${tab.id}-panel`; panels[index].setAttribute('role', 'tabpanel'); panels[index].setAttribute('aria-labelledby', tab.id); tab.setAttribute('aria-controls', panels[index].id);
      tab.addEventListener('keydown', event => {
        const next = event.key === 'ArrowRight' ? (index + 1) % 3 : event.key === 'ArrowLeft' ? (index + 2) % 3 : event.key === 'Home' ? 0 : event.key === 'End' ? 2 : null;
        if (next !== null) { event.preventDefault(); showPanel(next); tabs.children[next].focus(); }
      }); tabs.append(tab);
    });
    controls.replaceChildren(intro, tabs, ...panels); showPanel(0);
    const error = node('p', '', 'padlet-error'); error.setAttribute('role', 'alert');
    const save = node('button', 'Enregistrer l’apparence', 'btn primary'); save.type = 'submit';
    ui.form.append(node('p', 'Faites défiler les réglages vers le bas pour tout voir. L’aperçu ne modifie pas votre mur : cliquez sur « Enregistrer l’apparence » pour appliquer vos choix.', 'small'), error,
      row(save, button('Annuler', () => ui.dialog.close())));
    function draft() {
      rememberDimensions();
      return { ...item, layout, background: preset.value,
        background_url: null,
        appearance: { columns: ['grid', 'masonry'].includes(layout) ? Math.min(6, Number(columns.value)) : original.columns,
          layout_settings: structuredClone(dimensions), card_size: size.value, spacing: spacing.value, font: font.value,
          card_theme: theme.value, card_corners: corners.value, accent_color: accent.value, title_color: titleColor.value,
          background_color: backgroundMode.value === 'color' ? color.value : null,
          background_file_id: backgroundMode.value === 'photo' ? imageId : null,
          background_fit: fit.value, background_overlay: Number(overlay.value), sections: sections.map((section, index) => ({ ...section, title: section.title.trim() || `Colonne ${index + 1}` })) } };
    }
    function rememberDimensions() { dimensions[layout] = { columns: layout === 'columns' ? sections.length : Number(columns.value), rows: Number(rows.value) }; }
    function sync() {
      ui.dialog.dataset.dirty = 'true';
      if (layout === 'columns' && Number(columns.value) > 0 && Number(columns.value) !== sections.length) {
        const count = Number(columns.value);
        while (sections.length < count) sections.push({ id: `section-${crypto.randomUUID().slice(0, 8)}`, title: `Colonne ${sections.length + 1}` });
        sections = sections.slice(0, count); drawSections();
      }
      rememberDimensions();
      choices.querySelectorAll('button').forEach(choice => choice.setAttribute('aria-pressed', String(choice.dataset.layout === layout)));
      columns.options[0].disabled = layout === 'columns'; columns.options[0].hidden = layout === 'columns'; sectionEditor.hidden = layout !== 'columns';
      layoutNote.textContent = layoutDescriptions[layout];
      columnHelp.textContent = layout === 'columns' ? 'Chaque colonne est une rubrique que vous pouvez nommer ci-dessous. Si vous réduisez ce nombre, ses documents sont rangés dans la première colonne, sans être supprimés.' : 'Une colonne va de haut en bas. Choisissez combien de cartes placer côte à côte. « Automatique » laisse le site choisir selon la largeur de l’écran.';
      rowHelp.textContent = layout === 'columns' ? 'Une ligne correspond à une carte dans chaque rubrique. Les cartes suivantes restent disponibles avec « Page suivante ». Choisissez « Tout afficher » pour une longue liste.' : layout === 'horizontal' ? 'Les lignes sont empilées l’une sous l’autre. Les cartes continuent vers la droite. Choisissez aussi un nombre de colonnes pour répartir le mur sur plusieurs pages.' : 'Une ligne est une rangée de gauche à droite. Par exemple, 3 colonnes et 2 lignes affichent 6 cartes par page. Les documents suivants restent disponibles avec « Page suivante ».';
      if (layout === 'masonry') rowHelp.textContent += ' En mosaïque, les cartes gardent leurs hauteurs différentes.';
      rows.options[0].textContent = layout === 'horizontal' ? 'Automatique — une ligne' : 'Tout afficher sur une même page';
      const d = dimensions[layout]; dimensionsSummary.textContent = `Votre choix : ${d.columns || 'un nombre automatique de'} colonne${d.columns === 1 ? '' : 's'} et ${d.rows ? `${d.rows} ligne${d.rows === 1 ? '' : 's'}` : layout === 'horizontal' ? 'une ligne automatique' : 'toutes les lignes'}. Ces réglages sont conservés séparément pour chaque disposition.`;
      overlayHelp.textContent = `Éclaircissement : ${overlay.value} %. Déplacez le curseur vers la droite pour éclaircir la photo.`;
      sectionRows.querySelectorAll('input').forEach(input => { input.disabled = layout !== 'columns'; });
      preset.parentElement.hidden = backgroundMode.value !== 'preset'; color.parentElement.hidden = backgroundMode.value !== 'color';
      for (const element of [photo.parentElement, photoNote, removePhoto, fit.parentElement, overlay.parentElement]) element.hidden = backgroundMode.value !== 'photo';
      const value = draft();
      value.posts = item.posts.filter(post => !post.is_deleted).slice(0, 6);
      if (!value.posts.length) value.posts = [
        { id: 'preview-1', type: 'text', title: 'Vos documents, au même endroit', body: 'PDF, Word, images, audios et vidéos : chacun garde son lecteur.', color: 'default' },
        { id: 'preview-2', type: 'text', title: 'Une consigne pour guider les élèves', body: 'Le titre et la description de vos ressources restent visibles.', color: 'default' },
        { id: 'preview-3', type: 'text', title: 'Un mur à votre image', body: 'Choisissez la disposition et le fond qui conviennent à votre cours.', color: 'default' },
      ];
      preview.replaceChildren(node('p', 'Aperçu avant enregistrement', 'padlet-preview-label'), wallNode(value, true, { image: backgroundMode.value === 'photo' ? (localImage || (imageId ? originalImage : null)) : null, preview: true }));
    }
    controls.addEventListener('input', sync); controls.addEventListener('change', sync);
    photo.addEventListener('change', () => {
      error.textContent = ''; const file = photo.files[0];
      if (!file) return;
      if (file.size > 8 * 1024 * 1024 || !/\.(png|jpe?g|gif|webp)$/i.test(file.name)) {
        error.textContent = 'Choisissez une image PNG, JPEG, GIF ou WebP de moins de 8 Mo.'; photo.value = ''; return;
      }
      selectedFile = file; if (localImage) URL.revokeObjectURL(localImage); localImage = URL.createObjectURL(file); sync();
    });
    ui.dialog.addEventListener('close', () => {
      imageRequest.abort(); if (localImage) URL.revokeObjectURL(localImage); if (originalImage) URL.revokeObjectURL(originalImage);
    }, { once: true });
    ui.form.addEventListener('submit', async event => {
      event.preventDefault(); error.textContent = '';
      await busy(save, async () => {
        try {
          if (backgroundMode.value === 'photo' && selectedFile && selectedFile !== uploadedFile) {
            save.textContent = 'Envoi de la photo…'; const result = await uploadFile(item.id, selectedFile); imageId = result.id; uploadedFile = selectedFile;
          }
          if (backgroundMode.value === 'photo' && !imageId) throw new Error('Choisissez votre photo de fond.');
          const value = draft();
          await api(base(item.id), 'PUT', boardPayload(item, { layout, background: value.background, appearance: value.appearance }));
          ui.dialog.close(); await edit(item.id, savedPosition);
          toast('Apparence enregistrée. Les élèves verront cette version en rechargeant le mur.');
        } catch (cause) { error.textContent = message(cause); }
        finally { save.textContent = 'Enregistrer l’apparence'; }
      });
    });
    sync(); delete ui.dialog.dataset.dirty;
    if (item.background_url) fetch(safeUrl(item.background_url, true), { credentials: 'include', cache: 'no-store', signal: imageRequest.signal })
      .then(response => { if (!response.ok) throw new Error('Photo indisponible'); return response.blob(); })
      .then(blob => { if (ui.dialog.isConnected) { originalImage = URL.createObjectURL(blob); const dirty = ui.dialog.dataset.dirty; sync(); if (!dirty) delete ui.dialog.dataset.dirty; } })
      .catch(() => {});
  }
  async function edit(id, restore = null) {
    const version = ++drawVersion;
    const loaded = await api(base(id));
    if (version !== drawVersion) return;
    board = loaded; currentView = 'padlets';
    document.title = `${loaded.title} · Padlets · Mon Espace Prof`;
    document.querySelector('#openBoardBtn').hidden = true;
    document.querySelector('#pageTitle').textContent = 'Padlets';
    document.querySelector('#pageSubtitle').textContent = 'Préparer et partager vos ressources.';
    document.querySelectorAll('.nav-button[data-view]').forEach(el => el.classList.toggle('active', el.dataset.view === 'padlets'));
    const url = new URL(location.href); url.search = ''; url.searchParams.set('view', 'padlets'); url.searchParams.set('padlet', id);
    history.replaceState(null, '', url);
    const content = document.querySelector('#content');
    const toolbar = node('section', null, 'padlet-editor-toolbar');
    const back = button('Tous mes Padlets', () => { history.replaceState(null, '', '/?view=padlets'); setView('padlets'); });
    toolbar.append(row(back, node('span', loaded.is_archived ? 'Archivé' : loaded.is_published ? 'Publié' : 'Brouillon', 'padlet-status')),
      row(button('Personnaliser', () => customize(board), 'btn primary'), button('Réglages', () => settings(board)), button('Partager', () => share(board)),
        button(loaded.is_published ? 'Dépublier' : 'Publier', trigger => busy(trigger, async () => {
          await api(base(id), 'PUT', boardPayload(board, { is_published: !board.is_published })); await refresh();
        }), 'btn primary'), button(loaded.is_archived ? 'Désarchiver' : 'Archiver', trigger => busy(trigger, async () => {
          if (!confirm(loaded.is_archived ? 'Désarchiver ce Padlet ?' : 'Archiver ce Padlet ? Les élèves ne pourront plus le consulter.')) return;
          await api(base(id), 'PUT', boardPayload(board, { is_archived: !board.is_archived })); await refresh();
        })), button('Supprimer', async () => {
          if (!confirm('Supprimer définitivement ce Padlet et ses publications ? Les fichiers de votre cartable seront conservés.')) return;
          await api(base(id), 'DELETE'); history.replaceState(null, '', '/?view=padlets'); setView('padlets');
        }, 'btn danger')));
    toolbar.children[1].classList.add('padlet-toolbar-actions');
    const explanations = {
      Personnaliser: 'Choisir les lignes, les colonnes, les couleurs et le fond de ce mur.',
      Réglages: 'Changer le titre du mur, son lien ou son mot de passe.',
      Partager: 'Copier l’adresse du mur pour la donner aux élèves.',
      Publier: 'Autoriser les élèves à voir le mur avec son lien.',
      Dépublier: 'Fermer temporairement l’accès des élèves. Vos documents restent enregistrés.',
      Archiver: 'Mettre ce mur de côté et fermer son accès aux élèves.',
      Désarchiver: 'Sortir ce mur des archives pour le réutiliser.',
      Supprimer: 'Effacer ce mur définitivement. Une confirmation vous sera demandée.',
    };
    [...toolbar.children[1].querySelectorAll('button')].forEach(control => explainButton(control, explanations[control.textContent]));
    const add = node('section', null, 'padlet-add'); add.append(node('strong', 'Ajouter une ressource'));
    add.append(button('Ajouter un fichier', () => resourceForm('file')),
      button('Ajouter un lien', () => resourceForm('link')));
    explainButton(add.querySelectorAll('button')[0], 'Choisir un document, une image, un son ou une vidéo qui se trouve sur votre ordinateur.');
    explainButton(add.querySelectorAll('button')[1], 'Coller l’adresse d’une page Internet ou d’une vidéo en ligne.');
    const beginner = node('p', 'Votre Padlet est un mur de cartes. Une carte contient un document ou un lien. Pour commencer, cliquez sur « Ajouter un fichier ». Quand le mur est prêt, cliquez sur « Publier », puis « Partager ».', 'padlet-beginner-help');
    const cardHelp = node('p', 'Sur chaque carte : « Modifier » change son contenu, sa couleur ou sa colonne. « Avant » et « Après » changent sa place. « Masquer » la cache aux élèves ; « Afficher » la remet. « Supprimer » la place dans la corbeille, où vous pourrez la récupérer.', 'padlet-beginner-help');
    const wall = wallNode(loaded, false);
    content.replaceChildren(beginner, toolbar, add, cardHelp, wall);
    const deleted = loaded.posts.filter(post => post.is_deleted);
    if (deleted.length) {
      const trash = node('details', null, 'padlet-trash'); trash.append(node('summary', `Corbeille (${deleted.length})`));
      for (const post of deleted) trash.append(row(node('span', post.title), button('Restaurer', async () => {
        await api(`${base(id)}/posts/${post.id}/restore`, 'POST'); await refresh();
      }), button('Supprimer définitivement', async () => {
        if (!confirm('Supprimer définitivement cette publication de la corbeille ?')) return;
        await api(`${base(id)}/posts/${post.id}?permanent=true`, 'DELETE'); await refresh();
      }, 'btn danger')));
      content.append(trash);
    }
    if (restore) {
      const search = content.querySelector('.padlet-search input');
      if (search && restore.search) { search.value = restore.search; search.dispatchEvent(new Event('input')); }
      content.querySelector('.padlet-cards')?.dispatchEvent(new CustomEvent('padlet-page', { detail: { page: restore.page || 0, postId: restore.focusPost } }));
      window.scrollTo(restore.x, restore.y); const lane = content.querySelector('.padlet-cards'); lane.scrollLeft = restore.left;
    }
  }
  function position() { return { x: scrollX, y: scrollY, left: document.querySelector('#content .padlet-cards')?.scrollLeft || 0,
    page: Number(document.querySelector('#content .padlet-cards')?.dataset.page || 0), search: document.querySelector('#content .padlet-search input')?.value || '' }; }
  const refresh = () => edit(board.id, position());
  async function share(item) {
    const ui = dialog('Partager le Padlet');
    ui.form.append(node('p', item.is_archived ? 'Ce Padlet est archivé. Désarchivez-le pour rendre le lien accessible.' :
      !item.is_published ? 'Ce Padlet est en brouillon. Publiez-le pour que les élèves puissent le consulter.' :
      item.visibility === 'password' ? 'Envoyez le lien et le mot de passe à vos élèves.' : 'Toute personne avec ce lien peut consulter les ressources.'));
    const input = field(ui.form, 'Lien à partager', 'share', link(item)); input.readOnly = true;
    helpField(input, 'Cliquez sur « Copier le lien ». Ouvrez ensuite votre message ou votre cahier de texte, cliquez à l’endroit voulu, puis faites un clic droit et choisissez « Coller ».');
    ui.form.append(row(button('Copier le lien', async trigger => {
      try { await navigator.clipboard.writeText(link(item)); trigger.textContent = 'Lien copié'; }
      catch { input.select(); toast('Sélectionnez et copiez le lien.'); }
    }), button('Ouvrir', () => { location.assign(link(item)); }), button('Fermer', () => ui.dialog.close())));
    ui.form.addEventListener('submit', e => e.preventDefault());
  }
  function wallNode(item, publicView, options = {}) {
    for (const element of responsiveWalls.keys()) if (!element.isConnected) responsiveWalls.delete(element);
    const wall = node('section', null, 'padlet-wall'); wall.dataset.background = item.background;
    const a = appearanceOf(item), dimensions = dimensionsOf(item);
    wall.dataset.font = a.font; wall.dataset.corners = a.card_corners; wall.dataset.spacing = a.spacing;
    wall.style.setProperty('--padlet-card-width', ({ small: '230px', medium: '310px', large: '400px' })[a.card_size]);
    wall.style.setProperty('--padlet-vertical-width', ({ small: '600px', medium: '850px', large: '1100px' })[a.card_size]);
    wall.style.setProperty('--padlet-gap', ({ compact: '12px', comfortable: '22px', airy: '32px' })[a.spacing]);
    wall.style.setProperty('--column-count', String(dimensions.columns));
    wall.style.setProperty('--padlet-accent', a.accent_color);
    wall.style.setProperty('--padlet-title', item.background === 'wine' && a.title_color === '#4b1726' && !a.background_color ? '#fff5e6' : a.title_color);
    if (a.background_color) {
      wall.style.setProperty('--padlet-bg', a.background_color);
      const rgb = a.background_color.match(/[0-9a-f]{2}/gi).map(value => parseInt(value, 16));
      if (a.title_color === '#4b1726' && rgb[0] * .299 + rgb[1] * .587 + rgb[2] * .114 < 110) wall.style.setProperty('--padlet-title', '#fff5e6');
    }
    const image = options.image || safeUrl(item.background_url, true);
    if (image) {
      wall.classList.add('has-photo');
      const opacity = a.background_overlay / 100;
      wall.style.backgroundImage = `linear-gradient(rgba(255,255,255,${opacity}),rgba(255,255,255,${opacity})),url(${JSON.stringify(image)})`;
      wall.style.backgroundSize = a.background_fit === 'tile' ? 'auto,240px auto' : 'cover';
      wall.style.backgroundRepeat = a.background_fit === 'tile' ? 'repeat' : 'no-repeat';
      wall.style.setProperty('--padlet-title', a.title_color);
      const rgb = a.title_color.match(/[0-9a-f]{2}/gi).map(value => parseInt(value, 16));
      wall.style.setProperty('--padlet-header-surface', rgb.reduce((sum, value) => sum + value, 0) > 420 ? '#201b22d9' : '#ffffffdf');
    }
    const head = node('header', null, 'padlet-wall-head'); head.append(node('h1', item.title));
    if (item.description) head.append(node('p', item.description));
    const top = node('div', null, 'padlet-wall-top'); top.append(head); wall.append(top);
    if (['horizontal', 'columns'].includes(item.layout)) wall.append(node('p', 'Faites défiler le mur vers la droite pour découvrir les ressources.', 'padlet-scroll-hint'));
    const searchLabel = node('label', null, 'padlet-search'); searchLabel.append(node('span', 'Rechercher dans ce Padlet'));
    const search = node('input'); search.type = 'search'; search.placeholder = 'Titre, consigne, document…'; searchLabel.append(search);
    if (!options.preview) top.append(searchLabel);
    const cards = node('div', null, `padlet-cards ${item.layout}`); cards.setAttribute('aria-label', 'Ressources du Padlet');
    if (options.preview) cards.inert = true;
    if (dimensions.columns > 0) cards.dataset.columns = String(dimensions.columns);
    if (item.layout === 'vertical' && dimensions.columns !== 1) cards.classList.add('vertical-multi');
    const horizontalRows = Math.max(1, dimensions.rows);
    if (item.layout === 'horizontal' && (horizontalRows > 1 || dimensions.columns > 0)) {
      cards.classList.add('horizontal-rows'); cards.style.gridTemplateRows = `repeat(${horizontalRows},auto)`;
    }
    cards.tabIndex = 0;
    const posts = item.posts.filter(post => !post.is_deleted), lanes = new Map();
    const sectionIds = new Set(a.sections.map(section => section.id));
    const sectionFor = post => sectionIds.has(post.section_id) ? post.section_id : a.sections[0].id;
    if (item.layout === 'columns') for (const section of a.sections) {
      const column = node('section', null, 'padlet-column'); column.dataset.sectionId = section.id;
      const count = posts.filter(post => sectionFor(post) === section.id).length;
      column.append(row(node('h2', section.title), node('span', String(count), 'padlet-column-count')));
      const lane = node('div', null, 'padlet-column-posts'); column.append(lane); lanes.set(section.id, lane); cards.append(column);
      if (!publicView) {
        column.addEventListener('dragover', event => { if (dragId) { event.preventDefault(); column.classList.add('padlet-drop-target'); } });
        column.addEventListener('dragleave', event => { if (!column.contains(event.relatedTarget)) column.classList.remove('padlet-drop-target'); });
        column.addEventListener('drop', event => {
          event.preventDefault(); column.classList.remove('padlet-drop-target');
          if (dragId) moveToSection(dragId, section.id).catch(error => toast(message(error))); dragId = null;
        });
      }
    }
    const allCards = [];
    for (const [index, post] of posts.entries()) {
      const card = postCard(post, publicView, options.preview);
      allCards.push(card);
      card.dataset.sectionId = sectionFor(post);
      card.dataset.search = fold([post.title, post.description, post.instruction, post.body, post.file_name].join(' '));
      const color = cardColors[post.color] || (a.card_theme === 'pastel' ? Object.values(cardColors)[index % 5] : null);
      const dark = a.card_theme === 'dark' && !color;
      card.style.setProperty('--post-bg', color || (dark ? '#302c36' : '#fff'));
      card.style.setProperty('--post-ink', dark ? '#fff9f5' : '#302226');
      card.style.setProperty('--post-title', dark ? '#fff9f5' : a.accent_color);
      card.style.setProperty('--post-muted', dark ? '#ded3d4' : '#72504b');
      (lanes.get(card.dataset.sectionId) || (item.layout === 'columns' ? lanes.values().next().value : cards)).append(card);
    }
    if (!posts.length && item.layout !== 'columns') cards.append(node('p', publicView ? 'Les ressources arrivent bientôt.' : 'Ajoutez votre première ressource avec les boutons ci-dessus.', 'padlet-state'));
    const columnEmpty = new Map();
    if (item.layout === 'columns') for (const [id, lane] of lanes) {
      const note = node('p', '', 'padlet-column-empty'); lane.append(note); columnEmpty.set(id, note);
    }
    const empty = node('p', 'Aucune ressource ne correspond à votre recherche.', 'padlet-state'); empty.hidden = true;
    const pager = node('nav', null, 'padlet-pagination'); pager.setAttribute('aria-label', 'Pages du Padlet');
    let page = 0, pageCount = 1;
    const previous = button('Page précédente', () => { page--; redraw(); });
    const next = button('Page suivante', () => { page++; redraw(); });
    const status = node('span'); status.setAttribute('role', 'status');
    const instruction = node('p', 'Cliquez sur « Page suivante » pour voir les autres documents, ou « Page précédente » pour revenir. Un bouton grisé indique le début ou la fin du mur. Aucun document n’est supprimé.', 'padlet-pagination-help');
    pager.append(row(previous, status, next), instruction);
    let reserve = null, mosaicLanes = [];
    if (item.layout === 'masonry' && dimensions.rows > 0) {
      cards.classList.add('masonry-rows'); reserve = node('div', null, 'padlet-page-reserve'); reserve.hidden = true;
      cards.append(reserve); allCards.forEach(card => reserve.append(card));
    }
    function effectiveColumns() {
      if (['horizontal', 'columns'].includes(item.layout)) return dimensions.columns;
      if (dimensions.columns > 0) return Math.max(1, Number(getComputedStyle(cards).getPropertyValue('--column-count')) || dimensions.columns);
      const width = ({ small: 230, medium: 310, large: 400 })[a.card_size], gap = ({ compact: 12, comfortable: 22, airy: 32 })[a.spacing];
      return Math.max(1, Math.min(8, Math.floor(((cards.clientWidth || 700) + gap) / (width + gap))));
    }
    function matchingCards() { const query = fold(search.value.trim()); return allCards.filter(card => card.dataset.search.includes(query)); }
    function redraw(focusId = null) {
      const matching = matchingCards(), count = effectiveColumns(), rows = dimensions.rows;
      let groups = null, capacity = rows > 0 ? Math.max(1, count) * rows : Infinity;
      if (item.layout === 'horizontal') capacity = dimensions.columns > 0 ? dimensions.columns * horizontalRows : Infinity;
      if (item.layout === 'columns') {
        groups = new Map([...lanes.keys()].map(id => [id, matching.filter(card => card.dataset.sectionId === id)]));
        pageCount = rows > 0 ? Math.max(1, ...[...groups.values()].map(group => Math.ceil(group.length / rows))) : 1;
      } else pageCount = Math.max(1, Math.ceil(matching.length / capacity));
      if (focusId) {
        let index = matching.findIndex(card => card.dataset.postId === focusId);
        if (index < 0 && search.value) { search.value = ''; return redraw(focusId); }
        if (index >= 0) {
          if (groups) index = groups.get(matching[index].dataset.sectionId).findIndex(card => card.dataset.postId === focusId);
          page = Number.isFinite(groups ? (rows || Infinity) : capacity) ? Math.floor(index / (groups ? rows : capacity)) : 0;
        }
      }
      page = Math.max(0, Math.min(page, pageCount - 1)); cards.dataset.page = String(page);
      const visible = groups ? [...groups.values()].flatMap(group => rows > 0 ? group.slice(page * rows, (page + 1) * rows) : group)
        : matching.slice(Number.isFinite(capacity) ? page * capacity : 0, Number.isFinite(capacity) ? (page + 1) * capacity : undefined);
      const show = new Set(visible);
      for (const card of allCards) {
        if (!card.hidden && !show.has(card)) card.querySelectorAll('video,audio').forEach(media => media.pause());
        card.hidden = !show.has(card);
      }
      if (reserve) {
        while (mosaicLanes.length > count) mosaicLanes.pop().remove();
        while (mosaicLanes.length < count) { const lane = node('div', null, 'padlet-masonry-lane'); cards.insertBefore(lane, reserve); mosaicLanes.push(lane); }
        cards.style.setProperty('--page-columns', String(count));
        for (const card of allCards) if (!show.has(card) && card.parentElement !== reserve) reserve.append(card);
        visible.forEach((card, index) => {
          const target = mosaicLanes[Math.floor(index / rows)], slot = index % rows;
          const children = [...target.children].filter(child => !child.hidden);
          if (children[slot] !== card) target.insertBefore(card, children[slot] || null);
        });
      }
      if (groups) for (const [id, group] of groups) {
        const shown = group.filter(card => show.has(card)).length, lane = lanes.get(id), note = columnEmpty.get(id);
        lane.parentElement.querySelector('.padlet-column-count').textContent = rows > 0 ? `${shown} / ${group.length}` : String(group.length);
        note.hidden = shown > 0;
        note.textContent = group.length ? 'Les autres cartes de cette colonne sont sur les autres pages.' : 'Aucune carte dans cette colonne pour le moment.';
      }
      empty.hidden = matching.length > 0 || !search.value.trim();
      pager.hidden = !Number.isFinite(groups ? (rows || Infinity) : capacity);
      previous.disabled = page === 0; next.disabled = page >= pageCount - 1;
      status.textContent = `Page ${page + 1} sur ${pageCount} — ${visible.length} document${visible.length > 1 ? 's' : ''} affiché${visible.length > 1 ? 's' : ''} sur ${matching.length}`;
    }
    search.addEventListener('input', () => { page = 0; redraw(); });
    cards.addEventListener('padlet-page', event => { page = event.detail.page || 0; redraw(event.detail.postId || null); });
    responsiveWalls.set(cards, () => redraw(allCards.find(card => !card.hidden)?.dataset.postId));
    wall.append(pager, cards, empty); redraw();
    requestAnimationFrame(() => { if (cards.isConnected) redraw(); });
    return wall;
  }
  function resourceKind(post) {
    if (post.type !== 'file') return post.type;
    const mime = (post.mime_type || '').toLowerCase().split(';')[0];
    const extension = (post.file_name || '').split('.').pop().toLowerCase();
    if (['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(mime)) return 'image';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    if (mime === 'application/pdf' || extension === 'pdf') return 'pdf';
    if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || extension === 'docx') return 'docx';
    if (['pptx', 'odt', 'ods', 'odp'].includes(extension)) return 'office';
    if (mime.startsWith('text/') || mime === 'application/json') return 'plain';
    if (mime === 'application/zip' || extension === 'zip') return 'archive';
    return 'file';
  }
  function linkEmbedUrl(value) {
    const safe = safeUrl(value);
    if (!safe) return '';
    const url = new URL(safe), host = url.hostname.toLowerCase();
    let id = '';
    if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'].includes(host)) {
      if (host === 'youtu.be') id = url.pathname.slice(1);
      else if (url.pathname === '/watch') id = url.searchParams.get('v') || '';
      else id = url.pathname.replace(/^\/(?:embed|shorts)\//, '');
      if (/^[A-Za-z0-9_-]{11}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`;
    }
    if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(host)) {
      id = url.pathname.split('/').filter(Boolean).pop() || '';
      if (/^[0-9]{1,15}$/.test(id)) return `https://player.vimeo.com/video/${id}`;
    }
    return safe;
  }
  function postCard(post, publicView, preview = false) {
    const card = node('article', null, 'padlet-post'); card.dataset.postId = post.id;
    const kind = resourceKind(post);
    if (!publicView && !post.is_visible) card.classList.add('padlet-hidden');
    card.append(node('span', `${names[kind] || (kind === 'audio' ? 'Audio' : 'Fichier')}${!publicView && !post.is_visible ? ' · Masqué' : ''}`, 'padlet-kind'), node('h2', post.title));
    if (post.instruction) card.append(node('p', post.instruction, 'padlet-instruction'));
    if (post.description) card.append(node('p', post.description));
    if (post.body) card.append(node('div', post.body, 'padlet-text'));
    const source = safeUrl(post.content_url, true);
    if (kind === 'image' && source) {
      const image = node('img'); image.src = source; image.alt = post.description || post.title; image.loading = 'lazy';
      image.addEventListener('error', () => { image.replaceWith(node('p', 'Image indisponible. Rechargez la page.', 'padlet-error')); });
      card.append(image);
    } else if (['video', 'audio'].includes(kind) && source) {
      const video = node(kind); video.controls = true; video.preload = preview ? 'none' : 'metadata'; video.src = source;
      video.setAttribute('aria-label', post.title); video.playsInline = true;
      video.append(node('p', 'Votre navigateur ne peut pas lire ce média. Utilisez Télécharger.'));
      video.addEventListener('error', () => card.append(node('p', 'Ce média ne peut pas être lu dans ce navigateur. Téléchargez-le pour le consulter.', 'padlet-error')));
      card.append(video);
    } else if (preview && post.external_url) {
      card.append(node('p', 'Ressource en ligne', 'padlet-preview-attachment'));
    } else if (post.type === 'video' && post.external_url) {
      const url = safeUrl(post.external_url);
      if (/^https:\/\/(www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}|player\.vimeo\.com\/video\/[0-9]+)$/.test(url)) {
        card.append(button('Lire la vidéo', trigger => {
          const frame = node('iframe'); frame.title = post.title; frame.src = url;
          frame.setAttribute('allow', 'fullscreen; picture-in-picture'); frame.allowFullscreen = true;
          frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation'); trigger.replaceWith(frame);
        }));
      }
    } else if (post.type === 'link') {
      const url = safeUrl(post.external_url);
      if (url) {
        const frame = node('iframe'); frame.title = post.title; frame.src = linkEmbedUrl(url); frame.loading = 'lazy';
        frame.setAttribute('sandbox', new URL(frame.src).origin === location.origin ? 'allow-scripts allow-forms allow-presentation' : 'allow-scripts allow-same-origin allow-forms allow-presentation allow-popups');
        frame.setAttribute('allow', 'fullscreen; picture-in-picture'); frame.allowFullscreen = true;
        const a = node('a', 'Ouvrir le lien dans un nouvel onglet', 'btn'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
        card.append(frame, node('p', 'Si le site ne s’affiche pas ici, ouvrez-le dans un nouvel onglet.', 'small'), a);
      }
    } else if (source && ['docx', 'pdf'].includes(kind)) {
      card.append(button(`Ouvrir le ${names[kind]}`, () => kind === 'docx' ? word(post, publicView) : previewPdf(post), 'btn primary'));
      if (!publicView && kind === 'docx') card.append(button('Modifier le Word', () => word(post)));
    } else if (source) {
      card.append(button('Voir le fichier', () => previewFile(post, kind), 'btn primary'));
    }
    if (source) {
      const download = node('a', 'Télécharger', 'btn'); download.href = `${source}${source.includes('?') ? '&' : '?'}download=true`;
      download.download = post.file_name || post.title; card.append(download);
    } else if (['image', 'pdf', 'docx', 'file'].includes(post.type)) card.append(node('p', 'Fichier indisponible. Contactez votre professeur.', 'padlet-error'));
    if (!publicView) {
      card.draggable = true;
      card.addEventListener('dragstart', event => { dragId = post.id; event.dataTransfer.setData('text/plain', post.id); });
      card.addEventListener('dragover', event => { if (dragId) event.preventDefault(); });
      card.addEventListener('dragend', () => { dragId = null; document.querySelectorAll('.padlet-drop-target').forEach(el => el.classList.remove('padlet-drop-target')); });
      card.addEventListener('drop', event => {
        event.preventDefault(); event.stopPropagation();
        card.closest('.padlet-column')?.classList.remove('padlet-drop-target');
        if (dragId && dragId !== post.id) (board.layout === 'columns' ? moveToSection(dragId, card.dataset.sectionId, post.id) : reorder(dragId, post.id)).catch(error => toast(message(error)));
        dragId = null;
      });
      const active = board.posts.filter(p => !p.is_deleted);
      const index = active.findIndex(p => p.id === post.id);
      const before = button('← Avant', () => reorder(post.id, active[index - 1]?.id)); before.disabled = index === 0;
      const after = button('Après →', () => reorder(post.id, active[index + 1]?.id)); after.disabled = index === active.length - 1;
      card.append(row(button('Modifier', () => resourceForm(post.type, post)), before, after,
        button(post.is_visible ? 'Masquer' : 'Afficher', async () => {
          await api(`${base(board.id)}/posts/${post.id}`, 'PUT', postPayload(post, { is_visible: !post.is_visible })); await refresh();
        }), button('Supprimer', async () => {
          if (!confirm('Mettre cette ressource dans la corbeille du Padlet ?')) return;
          await api(`${base(board.id)}/posts/${post.id}`, 'DELETE'); await refresh();
        }, 'btn danger')));
    }
    return card;
  }
  function postPayload(post, extra = {}) {
    const keys = ['id', 'type', 'title', 'description', 'instruction', 'body', 'external_url', 'file_id', 'is_visible', 'section_id', 'color'];
    return { ...Object.fromEntries(keys.map(key => [key, post[key]])), ...extra };
  }
  async function reorder(id, target) {
    if (!target) return;
    const ids = board.posts.filter(p => !p.is_deleted).map(p => p.id);
    const from = ids.indexOf(id), to = ids.indexOf(target); ids.splice(from, 1); ids.splice(to, 0, id);
    await api(`${base(board.id)}/order`, 'PUT', { ids }); await refresh();
  }
  async function moveToSection(id, sectionId, target = null) {
    const post = board.posts.find(item => item.id === id); if (!post) return;
    if (post.section_id !== sectionId) await api(`${base(board.id)}/posts/${id}`, 'PUT', postPayload(post, { section_id: sectionId }));
    const active = board.posts.filter(item => !item.is_deleted && item.id !== id), ids = active.map(item => item.id);
    const last = active.filter(item => (item.section_id || appearanceOf(board).sections[0].id) === sectionId).at(-1);
    const to = target ? ids.indexOf(target) : last ? ids.indexOf(last.id) + 1 : ids.length;
    ids.splice(to < 0 ? ids.length : to, 0, id);
    await api(`${base(board.id)}/order`, 'PUT', { ids }); await refresh();
  }
  function resourceForm(type, post = null) {
    const ui = dialog(`${post ? 'Modifier' : 'Ajouter'} : ${names[type]}`);
    helpField(field(ui.form, 'Titre', 'title', post?.title, 'text', true), 'Écrivez le nom qui doit apparaître sur la carte, par exemple « Exercice pour lundi ».');
    helpField(field(ui.form, 'Description (facultatif)', 'description', post?.description, 'textarea', false, 5000), 'Présentez le document en quelques mots. Vous pouvez laisser ce champ vide.');
    helpField(field(ui.form, 'Consigne (facultatif)', 'instruction', post?.instruction, 'textarea', false, 5000), 'Expliquez ce que les élèves doivent faire avec ce document. Vous pouvez laisser ce champ vide.');
    if (board.layout === 'columns') select(ui.form, 'Colonne', 'section_id', appearanceOf(board).sections.map(section => [section.id, section.title]), post?.section_id || appearanceOf(board).sections[0].id);
    select(ui.form, 'Couleur de cette carte', 'color', [['default', 'Style du mur'], ['sand', 'Sable'], ['sky', 'Bleu ciel'], ['mint', 'Menthe'], ['rose', 'Rose'], ['lilac', 'Lilas']], post?.color || 'default');
    if (type === 'text') field(ui.form, 'Texte', 'body', post?.body, 'textarea', true, 30000);
    if (type === 'video' || type === 'link') helpField(field(ui.form, type === 'video' ? 'Lien YouTube ou Vimeo (ou importez une vidéo ci-dessous)' : 'Adresse du lien', 'external_url', post?.external_url, 'url', type === 'link', 2000), 'Sur la page Internet à partager, copiez l’adresse tout en haut du navigateur. Revenez ici, faites un clic droit dans ce champ et choisissez « Coller ».');
    let upload;
    if (!['text', 'link'].includes(type)) {
      upload = field(ui.form, post?.file_id ? 'Remplacer le fichier (facultatif)' : 'Importer le fichier', 'upload', '', 'file');
      upload.removeAttribute('maxlength');
      helpField(upload, 'Cliquez sur le bouton de choix de fichier. Dans la fenêtre qui s’ouvre, retrouvez votre document (par exemple dans « Téléchargements »), sélectionnez-le puis cliquez sur « Ouvrir ».');
      upload.accept = ({ image: '.png,.jpg,.jpeg,.gif,.webp', audio: '.mp3,.m4a,.wav,.ogg,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/ogg', video: '.mp4,video/*', docx: '.docx', pdf: '.pdf', file: '.png,.jpg,.jpeg,.gif,.webp,.mp4,.webm,.mov,.m4v,.mkv,.avi,.wmv,.flv,.mpeg,.mpg,.3gp,.ts,.m2ts,.mp3,.m4a,.wav,.ogg,.pdf,.zip,.json,.pptx,.docx,.odt,.ods,.odp,.txt,.csv,.md' })[type];
      if (type === 'audio') ui.form.append(node('p', 'Importez un fichier MP3, M4A, WAV ou OGG pour l’écouter directement dans le Padlet.', 'small'));
      if (type === 'video') ui.form.append(node('p', 'Importez un fichier MP4 pour le lire directement dans le Padlet.', 'small'));
      ui.form.append(node('p', type === 'docx' ? 'Word : 30 Mo maximum.' : 'Fichier : 250 Mo maximum, dans la limite de votre espace.', 'small'));
    }
    let uploadedId = post?.file_id || null, uploadedFile = null;
    const postId = post?.id || crypto.randomUUID();
    const error = node('p', '', 'padlet-error'); error.setAttribute('role', 'alert');
    const save = node('button', 'Enregistrer la ressource', 'btn primary'); save.type = 'submit';
    ui.form.append(error, row(save, button('Annuler', () => ui.dialog.close())));
    ui.form.addEventListener('submit', async event => {
      event.preventDefault(); error.textContent = '';
      if (save.disabled) return;
      await busy(save, async () => {
        try {
          save.textContent = 'Enregistrement en cours…';
          const values = Object.fromEntries(new FormData(ui.form)); delete values.upload;
          if (upload?.files[0] && upload.files[0] !== uploadedFile) {
            save.textContent = 'Envoi du fichier : 0 %';
            const response = await uploadFile(board.id, upload.files[0], percent => {
              save.textContent = percent === 100 ? 'Envoi terminé, traitement en cours…' : `Envoi du fichier : ${percent} %`;
            });
            uploadedId = response.id; uploadedFile = upload.files[0];
          }
          save.textContent = 'Enregistrement de la ressource…';
          const payload = { ...(post ? postPayload(post) : {}), ...values, type, id: postId, file_id: uploadedId };
          if (uploadedFile) payload.external_url = '';
          else if (values.external_url) payload.file_id = null;
          await api(post ? `${base(board.id)}/posts/${post.id}` : `${base(board.id)}/posts`, post ? 'PUT' : 'POST', payload);
          ui.dialog.close(); await edit(board.id, { ...position(), focusPost: post ? null : postId });
        } catch (cause) {
          error.textContent = message(cause);
          error.scrollIntoView({ block: 'nearest' });
        } finally { save.textContent = 'Enregistrer la ressource'; }
      });
    });
  }
  function uploadFile(id, file, onProgress) {
    const form = new FormData(); form.append('upload', file);
    return onProgress ? ServerAPI.uploadWithProgress(`${base(id)}/files`, form, onProgress) : api(`${base(id)}/files`, 'POST', form);
  }
  async function word(post = null, publicView = false) {
    const savedPosition = position(), id = board?.id, postId = post?.id || crypto.randomUUID();
    return WordDocuments.openExternal({
      title: post?.title || 'Nouveau document Word', url: post?.content_url,
      readOnly: publicView,
      external: publicView ? {} : {
        upload: file => uploadFile(id, file),
        async save(file) {
          const payload = { ...(post ? postPayload(post) : {}), id: postId, type: 'docx', title: file.title, file_id: file.id };
          const saved = await api(post ? `${base(id)}/posts/${post.id}` : `${base(id)}/posts`, post ? 'PUT' : 'POST', payload);
          board = saved; post = saved.posts.find(p => p.id === postId);
        },
      },
      onClose: () => publicView ? undefined : edit(id, savedPosition),
    });
  }
  function previewHeading(ui) {
    const head = node('header', null, 'padlet-preview-heading');
    head.append(ui.dialog.querySelector('h2'), button('Fermer', () => ui.dialog.close()));
    ui.dialog.prepend(head);
  }
  async function previewPdf(post) {
    const ui = dialog(post.title); ui.dialog.classList.add('padlet-pdf-dialog');
    previewHeading(ui);
    ui.form.addEventListener('submit', event => event.preventDefault());
    const status = node('p', 'Ouverture du PDF…'); status.setAttribute('role', 'status');
    const content = node('section', null, 'padlet-file-content padlet-pdf-page');
    const canvas = node('canvas'); canvas.setAttribute('role', 'img');
    const accessible = node('details'); accessible.append(node('summary', 'Lire le texte de cette page'));
    const text = node('p'); accessible.append(text);
    let documentPdf, loading, painting, index = 1, zoom = 1;
    const previous = button('Précédente', () => render(index - 1));
    const next = button('Suivante', () => render(index + 1));
    const smaller = button('−', () => render(index, Math.max(.5, zoom - .25))); smaller.setAttribute('aria-label', 'Réduire le PDF');
    const larger = button('+', () => render(index, Math.min(3, zoom + .25))); larger.setAttribute('aria-label', 'Agrandir le PDF');
    const controls = [previous, next, smaller, larger]; controls.forEach(el => { el.disabled = true; });
    const toolbar = row(previous, next, smaller, larger); toolbar.classList.add('padlet-preview-controls');
    content.append(canvas); ui.form.append(toolbar, status, content, accessible);
    ui.dialog.addEventListener('close', () => { painting?.cancel(); loading?.destroy().catch(() => {}); }, { once: true });
    async function render(pageNumber, magnification = zoom) {
      controls.forEach(el => { el.disabled = true; });
      try {
        index = pageNumber; zoom = magnification; canvas.removeAttribute('data-rendered');
        const page = await documentPdf.getPage(index), natural = page.getViewport({ scale: 1 });
        const scale = Math.min((content.clientWidth - 42) / natural.width, 2) * zoom;
        const viewport = page.getViewport({ scale: Math.max(.1, scale) });
        const ratio = Math.min(devicePixelRatio || 1, 2, 4096 / Math.max(viewport.width, viewport.height));
        canvas.width = Math.floor(viewport.width * ratio); canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = `${zoom * 100}%`; canvas.style.maxWidth = zoom <= 1 ? '100%' : 'none';
        canvas.setAttribute('aria-label', `Page ${index} sur ${documentPdf.numPages} — ${post.title}`);
        painting = page.render({ canvasContext: canvas.getContext('2d'), viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
        await painting.promise;
        if (!ui.dialog.isConnected) return;
        canvas.dataset.rendered = 'true';
        text.textContent = (await page.getTextContent()).items.map(item => item.str || '').join(' ');
        status.textContent = `Page ${index} sur ${documentPdf.numPages}`;
        content.scrollTo(0, 0);
      } catch (error) {
        if (ui.dialog.isConnected) status.textContent = 'Impossible d’afficher cette page du PDF. Rechargez le Padlet et réessayez.';
      } finally {
        previous.disabled = index <= 1; next.disabled = index >= documentPdf.numPages;
        smaller.disabled = zoom <= .5; larger.disabled = zoom >= 3;
      }
    }
    try {
      pdfRendererPromise ||= import(new URL('assets/pdf-viewer/pdf.js?v=1', document.baseURI).href).catch(error => { pdfRendererPromise = null; throw error; });
      const pdf = await pdfRendererPromise;
      if (!ui.dialog.isConnected) return;
      const resources = new URL('assets/pdf-viewer/', document.baseURI);
      pdf.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.js?v=1', resources).href;
      loading = pdf.getDocument({ url: safeUrl(post.content_url, true), withCredentials: true,
        cMapUrl: new URL('cmaps/', resources).href, cMapPacked: true,
        standardFontDataUrl: new URL('standard_fonts/', resources).href, wasmUrl: new URL('wasm/', resources).href,
        isEvalSupported: false, enableXfa: false });
      documentPdf = await loading.promise;
      if (ui.dialog.isConnected) await render(1);
    } catch (error) {
      if (ui.dialog.isConnected) status.textContent = 'Impossible d’ouvrir ce PDF. Vérifiez qu’il est valide et sans mot de passe, puis réessayez.';
    }
  }
  async function previewFile(post, kind) {
    const ui = dialog(post.title); ui.dialog.classList.add('padlet-file-dialog');
    previewHeading(ui);
    ui.form.addEventListener('submit', event => event.preventDefault());
    const content = node('section', null, 'padlet-file-content'); content.setAttribute('aria-label', 'Contenu du fichier');
    const status = node('p', 'Ouverture du fichier…'); status.setAttribute('role', 'status');
    content.append(status); ui.form.append(content);
    try {
      if (!['office', 'plain', 'archive'].includes(kind)) throw new Error('Ce format ne dispose pas encore de lecteur intégré. Ajoutez une version PDF pour le consulter directement.');
      if (post.size_bytes > (kind === 'plain' ? 5 : 30) * 1024 * 1024) throw new Error('Ce fichier est trop volumineux pour le lecteur intégré. Ajoutez une version PDF plus légère.');
      const response = await fetch(safeUrl(post.content_url, true), { credentials: 'include', cache: 'no-store' });
      if (!response.ok) throw new Error('Le fichier est indisponible ou votre accès a expiré. Rechargez le Padlet.');
      const bytes = await response.arrayBuffer();
      if (!ui.dialog.isConnected) return;
      if (kind === 'plain') {
        content.replaceChildren(node('pre', new TextDecoder().decode(bytes), 'padlet-file-text'));
      } else if (kind === 'archive') {
        const files = listZipEntryNames(bytes);
        const list = node('ul'); for (const name of files.slice(0, 1000)) list.append(node('li', name));
        content.replaceChildren(node('p', `${files.length} élément(s) dans cette archive`), list);
      } else {
        // Existing Office renderer escapes document text and only embeds raster images.
        const html = await officeDocumentToHtml(bytes);
        if (ui.dialog.isConnected) content.innerHTML = html;
      }
    } catch (error) {
      if (ui.dialog.isConnected) content.replaceChildren(node('p', message(error), 'padlet-error'));
    }
  }
  async function openPublic() {
    document.querySelector('#appPage').hidden = true; document.querySelector('#loginPage').hidden = true;
    document.querySelector('#boardPage').hidden = true;
    const robots = document.querySelector('meta[name=robots]'); if (robots) robots.content = 'noindex, nofollow, noarchive';
    document.querySelector('link[rel=canonical]')?.remove();
    let root = document.querySelector('#padletPublic');
    if (!root) { root = node('main'); root.id = 'padletPublic'; document.body.append(root); }
    try { publicSlug = decodeURIComponent(location.pathname.split('/')[2] || ''); } catch { publicSlug = ''; }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(publicSlug)) return errorBox(root, new Error('Ce lien Padlet est invalide.'));
    root.replaceChildren(node('p', 'Chargement du Padlet…', 'padlet-state'));
    try {
      const item = await api(publicBase());
      document.title = `${item.title} · Padlet · Mon Espace Prof`;
      const nav = node('nav', null, 'padlet-public-nav');
      nav.append(node('span', 'Mon Espace Prof · Padlet'), button('Quitter', async () => {
        await api(`${publicBase()}/lock`, 'POST'); location.assign('/');
      }));
      root.replaceChildren(nav, wallNode(item, true));
    } catch (error) {
      if (error.status !== 401) return errorBox(root, error, openPublic);
      const gate = node('section', null, 'padlet-gate');
      gate.append(node('p', 'Mon Espace Prof'), node('h1', 'Votre Padlet est protégé'), node('p', 'Saisissez le mot de passe transmis par votre professeur. Aucun compte n’est nécessaire.'));
      const form = node('form'); const password = field(form, 'Mot de passe du Padlet', 'password', '', 'password', true, 128); password.autocomplete = 'current-password';
      const status = node('p', '', 'padlet-error'); status.setAttribute('role', 'alert');
      const submit = node('button', 'Accéder au Padlet', 'btn primary'); submit.type = 'submit';
      form.append(status, submit); gate.append(form, button('Quitter', () => location.assign('/'))); root.replaceChildren(gate);
      form.addEventListener('submit', async event => {
        event.preventDefault(); status.textContent = '';
        await busy(submit, async () => {
          try { await api(`${publicBase()}/unlock`, 'POST', { password: password.value }); password.value = ''; await openPublic(); }
          catch (cause) { status.textContent = message(cause); password.value = ''; password.focus(); }
        });
      });
    }
  }
  function dashboardShortcut() {
    const actions = document.querySelector('.welcome-actions');
    if (actions && !actions.querySelector('[data-padlet-shortcut]')) {
      const shortcut = button('Mes Padlets', () => setView('padlets')); shortcut.dataset.padletShortcut = ''; actions.append(shortcut);
    }
  }
  function openLinkDialog() {
    const ui = dialog('Ouvrir un Padlet');
    ui.form.append(node('p', 'Collez le lien ou le nom du Padlet transmis par votre professeur.'));
    const input = field(ui.form, 'Lien ou nom du Padlet', 'address', '', 'text', true, 2000);
    const error = node('p', '', 'padlet-error'); error.setAttribute('role', 'alert');
    const go = node('button', 'Ouvrir le Padlet', 'btn primary'); go.type = 'submit';
    ui.form.append(error, row(go, button('Annuler', () => ui.dialog.close())));
    ui.form.addEventListener('submit', event => {
      event.preventDefault();
      const raw = input.value.trim();
      const address = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw) ? `/padlet/${raw}` : raw;
      const url = safeUrl(address, true);
      if (!url || !/^\/padlet\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/.test(new URL(url).pathname)) {
        error.textContent = 'Collez un lien Padlet de Mon Espace Prof ou le nom fourni par votre professeur.'; return;
      }
      ui.dialog.close(); location.assign(url);
    });
  }
  return { home, openPublic, openLinkDialog, createFromLesson: id => settings(null, id), dashboardShortcut,
    hasChanges: () => Boolean(document.querySelector('.padlet-dialog[data-dirty="true"]')) };
})();
