// RM NIERUCHOMOŚCI, Skaner
// Zdjęcia stron dokumentu -> automatyczny kadr, prostowanie, poprawa jakości -> zaznaczone strony
// w jeden PDF (opcjonalnie z hasłem AES-256) albo jako numerowane JPG.
// Wszystko w pamięci telefonu. Żadnego serwera, żadnego zapisu zdjęć na stałe.
'use strict';

// numer wersji widoczny w zielonym pasku; podbijać razem z ?v= w index.html i CACHE w sw.js
const WERSJA = 10;

const $ = (s) => document.querySelector(s);
document.querySelectorAll('[data-wersja]').forEach((el) => { el.textContent = 'v' + WERSJA; });

const TRYBY = [
  { k: 'kolor', n: 'Kolor' },
  { k: 'szary', n: 'Szarość' },
  { k: 'czb', n: 'Czarno-białe' },
  { k: 'oryginal', n: 'Oryginał' }
];

const stan = {
  strony: [],      // { id, zrodlo: Blob, rogi, wykryto, tryb, obrot, wynik: Blob, w, h, mini: url, wybrana }
  tryb: 'kolor',
  format: 'pdf',   // 'pdf' = zaznaczone strony w jeden plik, 'jpg' = każda strona osobno, numerowana
  pliki: null,     // gotowe pliki (File[]) z ostatniego zapisu
  zapisano: true,  // czy obecny stan stron trafił już do pliku (ostrzeżenie przed zamknięciem)
  ed: null         // edytowana strona: { s, rogi, tryb, obrot, obraz: canvas }
};

const wybrane = () => stan.strony.filter((s) => s.wybrana);
const nr2 = (n) => String(n).padStart(2, '0');

// coś się zmieniło w stronach: gotowe pliki są nieaktualne
function zmiana() {
  stan.pliki = null; stan.zapisano = !stan.strony.length;
  const g = $('#z-gotowe'); if (g) g.hidden = true;
}
try { const t = localStorage.getItem('rm-skaner-tryb'); if (TRYBY.some((x) => x.k === t)) stan.tryb = t; } catch (e) {}

let licznikId = 0;

// ---------- POMOCNICZE ----------

function pokaz(ekran) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'ekran-' + ekran));
  $('#dol').hidden = ekran !== 'lista';
  window.scrollTo(0, 0);
}

let toastT = null;
function toast(t, ms = 2200) {
  const el = $('#toast'); el.textContent = t; el.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, ms);
}

function zaslona(t) {
  $('#zaslona').hidden = !t;
  if (t) $('#zaslona-tekst').textContent = t;
}

const oddech = () => new Promise((r) => setTimeout(r, 30)); // daj ekranowi się odrysować
const zwolnij = (c) => { if (c) { c.width = 0; c.height = 0; } };

function chipsy(kontener, wybrany, naKlik) {
  kontener.innerHTML = '';
  for (const t of TRYBY) {
    const b = document.createElement('button');
    b.className = 'chip' + (t.k === wybrany ? ' on' : '');
    b.textContent = t.n;
    b.addEventListener('click', () => naKlik(t.k));
    kontener.appendChild(b);
  }
}

// ---------- OBRÓBKA STRONY ----------

async function przelicz(s, zrodloCanvas) {
  const zr = zrodloCanvas || await Skan.wczytaj(s.zrodlo);
  const wynik = Skan.przetworz(zr, s.rogi, s.tryb, s.obrot);
  if (!zrodloCanvas) zwolnij(zr);
  s.wynik = await Skan.doBloba(wynik, 'image/jpeg', s.tryb === 'czb' ? 0.9 : 0.92);
  s.w = wynik.width; s.h = wynik.height;
  const m = Skan.miniatura(wynik);
  if (s.mini) URL.revokeObjectURL(s.mini);
  s.mini = URL.createObjectURL(await Skan.doBloba(m, 'image/jpeg', 0.8));
  zwolnij(wynik); zwolnij(m);
}

// nowa strona z płótna zdjęcia; hint = rogi z podglądu na żywo (to, co Rafał widział na ekranie)
async function dodajStrone(zr, hint) {
  // z podglądu: ramka już znaleziona, tylko dociągamy ją do krawędzi w pełnej rozdzielczości (szybko)
  const rogi = hint ? Skan.dociagnij(zr, hint) : Skan.wykryj(zr);
  const s = {
    id: ++licznikId, zrodlo: await Skan.doBloba(zr, 'image/jpeg', 0.92),
    rogi: rogi || Skan.PELNY, wykryto: !!rogi, tryb: stan.tryb, obrot: 0, wybrana: true
  };
  await przelicz(s, zr);
  stan.strony.push(s);
  zmiana();
  return s;
}

async function dodajPliki(pliki) {
  pliki = Array.from(pliki || []).filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
  if (!pliki.length) return;
  let nieudane = 0;
  for (let i = 0; i < pliki.length; i++) {
    zaslona(pliki.length > 1 ? `Przetwarzam stronę ${i + 1} z ${pliki.length}…` : 'Kadruję i poprawiam…');
    await oddech();
    try {
      const zr = await Skan.wczytaj(pliki[i]);
      await dodajStrone(zr);
      zwolnij(zr);
    } catch (e) {
      nieudane++;
    }
  }
  zaslona(null);
  zmiana();
  rysujListe();
  if (nieudane) toast(`Nie udało się wczytać ${nieudane} zdjęć`);
  else toast(pliki.length > 1 ? `Dodano ${pliki.length} stron` : `Strona ${stan.strony.length} dodana`);
}

// ---------- LISTA ----------

function rysujListe() {
  const n = stan.strony.length, k = wybrane().length;
  $('#pusto').hidden = n > 0;
  $('#btn-pdf').disabled = k === 0;
  $('#btn-jpg').disabled = k === 0;
  $('#btn-pdf').textContent = n ? `📄 PDF ${k}` : '📄 PDF';
  $('#btn-jpg').textContent = n ? `🖼 JPG ${k}` : '🖼 JPG';
  $('#tryb-wszystkie').hidden = n === 0;
  $('#wybor').hidden = n === 0;
  $('#wybor-hint').hidden = n === 0;
  $('#wybor-tekst').textContent = k === n ? `Zaznaczone wszystkie strony: ${n}` : `Zaznaczone: ${k} z ${n}`;
  $('#wybor-wszystkie').textContent = k === n ? 'Odznacz wszystkie' : 'Zaznacz wszystkie';
  $('#wybor-usun').hidden = k === 0;
  $('#wybor-usun').textContent = `🗑 Usuń zaznaczone (${k})`;
  chipsy($('#tryb-domyslny'), stan.tryb, (t) => {
    stan.tryb = t;
    try { localStorage.setItem('rm-skaner-tryb', t); } catch (e) {}
    rysujListe();
  });

  const siatka = $('#siatka');
  siatka.innerHTML = '';
  stan.strony.forEach((s, i) => {
    const el = document.createElement('div');
    el.className = 'strona' + (s.wybrana ? '' : ' odznaczona');
    el.innerHTML = `
      <div class="strona-obraz">
        <img alt="Strona ${i + 1}">
        <span class="strona-nr">Str. ${i + 1}</span>
        <button class="strona-check" aria-label="${s.wybrana ? 'Odznacz' : 'Zaznacz'} stronę ${i + 1}" aria-pressed="${s.wybrana}">${s.wybrana ? '✓' : ''}</button>
        ${s.wykryto ? '' : '<span class="strona-uwaga">Sprawdź kadr</span>'}
        <button class="strona-lupa" aria-label="Podgląd strony ${i + 1}">🔍</button>
      </div>
      <div class="strona-akcje">
        <button data-a="lewo" aria-label="Przesuń wcześniej" ${i === 0 ? 'disabled' : ''}>◀</button>
        <button data-a="kadr" aria-label="Popraw kadr">✂️</button>
        <button data-a="obroc" aria-label="Obróć">↻</button>
        <button data-a="usun" aria-label="Usuń">🗑</button>
        <button data-a="prawo" aria-label="Przesuń dalej" ${i === n - 1 ? 'disabled' : ''}>▸</button>
      </div>`;
    el.querySelector('img').src = s.mini;
    // dotknięcie strony = zaznacz / odznacz; kadr poprawia się nożyczkami ✂️
    el.querySelector('.strona-obraz').addEventListener('click', () => {
      s.wybrana = !s.wybrana;
      zmiana(); rysujListe();
    });
    el.querySelector('.strona-lupa').addEventListener('click', (e) => { e.stopPropagation(); Podglad.otworz(s); });
    el.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => akcja(b.dataset.a, s)));
    siatka.appendChild(el);
  });
}

$('#wybor-wszystkie').addEventListener('click', () => {
  const wszystkie = wybrane().length === stan.strony.length;
  stan.strony.forEach((s) => { s.wybrana = !wszystkie; });
  zmiana(); rysujListe();
});

$('#wybor-usun').addEventListener('click', () => {
  const doUsuniecia = wybrane();
  if (!doUsuniecia.length) return;
  const zostaje = stan.strony.length - doUsuniecia.length;
  const pyt = zostaje ? `Usunąć zaznaczone strony (${doUsuniecia.length})? Zostanie ${zostaje}.` : `Usunąć wszystkie strony (${doUsuniecia.length})? Upewnij się, że plik jest zapisany.`;
  if (!confirm(pyt)) return;
  for (const s of doUsuniecia) if (s.mini) URL.revokeObjectURL(s.mini);
  stan.strony = stan.strony.filter((s) => !doUsuniecia.includes(s));
  zmiana(); rysujListe();
  toast(`Usunięto stron: ${doUsuniecia.length}`, 1500);
});

async function akcja(a, s) {
  const i = stan.strony.indexOf(s);
  if (a === 'kadr') return otworzEdytor(s);
  if (a === 'lewo' && i > 0) [stan.strony[i - 1], stan.strony[i]] = [stan.strony[i], stan.strony[i - 1]];
  if (a === 'prawo' && i < stan.strony.length - 1) [stan.strony[i + 1], stan.strony[i]] = [stan.strony[i], stan.strony[i + 1]];
  if (a === 'usun') {
    if (!confirm(`Usunąć stronę ${i + 1}?`)) return;
    if (s.mini) URL.revokeObjectURL(s.mini);
    stan.strony.splice(i, 1);
  }
  if (a === 'obroc') {
    zaslona('Obracam…'); await oddech();
    s.obrot = (s.obrot + 90) % 360;
    await przelicz(s);
    zaslona(null);
  }
  zmiana();
  rysujListe();
}

$('#tryb-wszystkie').addEventListener('click', async () => {
  const n = stan.strony.length;
  for (let i = 0; i < n; i++) {
    zaslona(`Zmieniam jakość, strona ${i + 1} z ${n}…`); await oddech();
    stan.strony[i].tryb = stan.tryb;
    await przelicz(stan.strony[i]);
  }
  zaslona(null); zmiana(); rysujListe();
  toast('Zmieniono jakość wszystkich stron');
});

// ---------- EDYTOR KADRU ----------

const MAX_EDYTOR = 1600;
let podgladT = null;

async function otworzEdytor(s) {
  zaslona('Otwieram…'); await oddech();
  const obraz = await Skan.wczytaj(s.zrodlo, MAX_EDYTOR);
  zaslona(null);
  stan.ed = { s, rogi: s.rogi.map((p) => p.slice()), tryb: s.tryb, obrot: s.obrot, obraz };
  $('#ed-tytul').textContent = `Strona ${stan.strony.indexOf(s) + 1}`;
  const c = $('#ed-obraz');
  c.width = obraz.width; c.height = obraz.height;
  c.getContext('2d').drawImage(obraz, 0, 0);
  pokaz('edytor');
  dopasujPole();
  rysujRamke();
  chipsyEd();
  odswiezPodglad(0);
}

function dopasujPole() {
  const ed = stan.ed; if (!ed) return;
  const maxW = Math.min(document.querySelector('.app').clientWidth - 32, 788);
  const maxH = Math.max(260, window.innerHeight * 0.58);
  const s = Math.min(maxW / ed.obraz.width, maxH / ed.obraz.height);
  const pole = $('#ed-pole');
  pole.style.width = Math.round(ed.obraz.width * s) + 'px';
  pole.style.height = Math.round(ed.obraz.height * s) + 'px';
  rysujRamke();
}
window.addEventListener('resize', dopasujPole);

function rysujRamke() {
  const ed = stan.ed; if (!ed) return;
  const pole = $('#ed-pole'), W = pole.clientWidth, H = pole.clientHeight;
  $('#ed-ramka').setAttribute('viewBox', `0 0 ${W} ${H}`);
  $('#ed-wielokat').setAttribute('points', ed.rogi.map(([x, y]) => `${x * W},${y * H}`).join(' '));
  document.querySelectorAll('.rog').forEach((r) => {
    const [x, y] = ed.rogi[+r.dataset.i];
    r.style.left = x * W + 'px'; r.style.top = y * H + 'px';
  });
}

function chipsyEd() {
  chipsy($('#ed-tryb'), stan.ed.tryb, (k) => { stan.ed.tryb = k; chipsyEd(); odswiezPodglad(0); });
}

// szybki podgląd z obrazu edytora (mniejsza rozdzielczość), pełna obróbka dopiero po "Gotowe"
function odswiezPodglad(opozn = 250) {
  clearTimeout(podgladT);
  podgladT = setTimeout(async () => {
    const ed = stan.ed; if (!ed) return;
    const w = Skan.przetworz(ed.obraz, ed.rogi, ed.tryb, ed.obrot);
    const m = Skan.miniatura(w, 900);
    const b = await Skan.doBloba(m, 'image/jpeg', 0.8);
    zwolnij(w); zwolnij(m);
    const img = $('#ed-podglad');
    if (img.src) URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(b);
  }, opozn);
}

// przeciąganie rogów + lupa (palec zasłania róg, lupa pokazuje go powiększonego)
(function () {
  let aktywny = null;
  const lupa = $('#lupa'), lctx = lupa.getContext('2d');

  function pokazLupe(x, y) {
    const ed = stan.ed, pole = $('#ed-pole'), W = pole.clientWidth, H = pole.clientHeight;
    const ZOOM = 3, R = lupa.width;
    const sx = x * ed.obraz.width, sy = y * ed.obraz.height;
    const zakres = R / ZOOM * (ed.obraz.width / W);
    lctx.fillStyle = '#000'; lctx.fillRect(0, 0, R, R);
    lctx.drawImage(ed.obraz, sx - zakres / 2, sy - zakres / 2, zakres, zakres, 0, 0, R, R);
    lctx.strokeStyle = '#22c55e'; lctx.lineWidth = 2;
    lctx.beginPath(); lctx.moveTo(R / 2, 0); lctx.lineTo(R / 2, R); lctx.moveTo(0, R / 2); lctx.lineTo(R, R / 2); lctx.stroke();
    // lupa nad palcem, przy górnej krawędzi pod palcem
    let lx = x * W - R / 2, ly = y * H - R - 50;
    if (ly < -20) ly = y * H + 50;
    lx = Math.max(-10, Math.min(W - R + 10, lx));
    lupa.style.left = lx + 'px'; lupa.style.top = ly + 'px';
    lupa.hidden = false;
  }

  document.querySelectorAll('.rog').forEach((r) => {
    r.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      aktywny = { i: +r.dataset.i, id: e.pointerId };
      try { r.setPointerCapture(e.pointerId); } catch (err) {}
      const [x, y] = stan.ed.rogi[aktywny.i];
      pokazLupe(x, y);
    });
    r.addEventListener('pointermove', (e) => {
      if (!aktywny || e.pointerId !== aktywny.id) return;
      const pr = $('#ed-pole').getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - pr.left) / pr.width));
      const y = Math.min(1, Math.max(0, (e.clientY - pr.top) / pr.height));
      stan.ed.rogi[aktywny.i] = [x, y];
      rysujRamke();
      pokazLupe(x, y);
    });
    const koniec = (e) => {
      if (!aktywny || e.pointerId !== aktywny.id) return;
      aktywny = null; lupa.hidden = true;
      odswiezPodglad();
    };
    r.addEventListener('pointerup', koniec);
    r.addEventListener('pointercancel', koniec);
  });
})();

$('#ed-wykryj').addEventListener('click', () => {
  const r = Skan.wykryj(stan.ed.obraz);
  if (!r) { toast('Nie widzę wyraźnie kartki. Ustaw rogi ręcznie.'); return; }
  stan.ed.rogi = r; rysujRamke(); odswiezPodglad(0);
});
$('#ed-calosc').addEventListener('click', () => { stan.ed.rogi = Skan.PELNY.map((p) => p.slice()); rysujRamke(); odswiezPodglad(0); });
$('#ed-lewo').addEventListener('click', () => { stan.ed.obrot = (stan.ed.obrot + 270) % 360; odswiezPodglad(0); toast('Obrócono w lewo', 1000); });
$('#ed-prawo').addEventListener('click', () => { stan.ed.obrot = (stan.ed.obrot + 90) % 360; odswiezPodglad(0); toast('Obrócono w prawo', 1000); });

function zamknijEdytor() {
  const ed = stan.ed; if (!ed) return;
  clearTimeout(podgladT);
  zwolnij(ed.obraz);
  const img = $('#ed-podglad'); if (img.src) { URL.revokeObjectURL(img.src); img.removeAttribute('src'); }
  stan.ed = null;
  pokaz('lista');
}

$('#ed-anuluj').addEventListener('click', zamknijEdytor);
$('#ed-zapisz').addEventListener('click', async () => {
  const ed = stan.ed, s = ed.s;
  s.rogi = ed.rogi; s.tryb = ed.tryb; s.obrot = ed.obrot; s.wykryto = true;
  zaslona('Zapisuję stronę…'); await oddech();
  await przelicz(s);
  zaslona(null);
  zmiana();
  zamknijEdytor();
  rysujListe();
});

// ---------- ZAPIS: PDF albo JPG ----------

function domyslnaNazwa() {
  const d = new Date();
  return `Skan ${d.getFullYear()}-${nr2(d.getMonth() + 1)}-${nr2(d.getDate())} ${nr2(d.getHours())}.${nr2(d.getMinutes())}`;
}

function rysujFormat() {
  const pdf = stan.format === 'pdf', k = wybrane().length;
  $('#z-fmt-pdf').classList.toggle('on', pdf);
  $('#z-fmt-jpg').classList.toggle('on', !pdf);
  $('#z-fmt-opis').textContent = pdf
    ? `Zaznaczone strony (${k}) połączą się w jeden plik PDF, w kolejności z listy.`
    : `Każda zaznaczona strona (${k}) to osobny plik JPG z numerem strony w nazwie.`;
  $('#z-haslo-sekcja').hidden = !pdf;
  $('#z-jpg-uwaga').hidden = pdf;
  $('#z-utworz').textContent = pdf ? '📄 Utwórz PDF' : `🖼 Utwórz JPG (${k})`;
}

function ustawFormat(f) {
  if (stan.format === f) return;
  stan.format = f;
  try { localStorage.setItem('rm-skaner-format', f); } catch (e) {}
  stan.pliki = null; $('#z-gotowe').hidden = true;
  rysujFormat();
}
try { const f = localStorage.getItem('rm-skaner-format'); if (f === 'pdf' || f === 'jpg') stan.format = f; } catch (e) {}
$('#z-fmt-pdf').addEventListener('click', () => ustawFormat('pdf'));
$('#z-fmt-jpg').addEventListener('click', () => ustawFormat('jpg'));

function otworzZapis() {
  if (!wybrane().length) return toast('Zaznacz co najmniej jedną stronę.');
  if (!$('#z-nazwa').value) $('#z-nazwa').value = domyslnaNazwa();
  $('#z-blad').hidden = true;
  $('#z-gotowe').hidden = !stan.pliki;
  rysujFormat();
  pokaz('zapis');
}

const niewazne = () => { stan.pliki = null; $('#z-gotowe').hidden = true; };
$('#z-haslo-wl').addEventListener('change', (e) => { $('#z-haslo-box').hidden = !e.target.checked; niewazne(); });
$('#z-pokaz').addEventListener('change', (e) => { const t = e.target.checked ? 'text' : 'password'; $('#z-haslo1').type = t; $('#z-haslo2').type = t; });
['#z-nazwa', '#z-haslo1', '#z-haslo2'].forEach((s) => $(s).addEventListener('input', niewazne));

function blad(t) { const el = $('#z-blad'); el.textContent = t; el.hidden = !t; }

$('#z-utworz').addEventListener('click', async () => {
  blad('');
  const strony = wybrane();
  if (!strony.length) return blad('Nie ma zaznaczonych stron.');
  const pdf = stan.format === 'pdf';
  let haslo = null;
  if (pdf && $('#z-haslo-wl').checked) {
    haslo = $('#z-haslo1').value;
    if (haslo.length < 6) return blad('Hasło musi mieć co najmniej 6 znaków.');
    if (haslo !== $('#z-haslo2').value) return blad('Hasła się różnią.');
  }
  const baza = $('#z-nazwa').value.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\.(pdf|jpe?g)$/i, '').trim() || domyslnaNazwa();
  zaslona(pdf ? (haslo ? 'Łączę strony i szyfruję PDF…' : 'Łączę strony w PDF…') : 'Przygotowuję JPG…'); await oddech();
  try {
    if (pdf) {
      const dane = [];
      for (const s of strony) dane.push({ jpeg: new Uint8Array(await s.wynik.arrayBuffer()), w: s.w, h: s.h });
      const blob = await PdfRM.zloz(dane, { haslo });
      stan.pliki = [new File([blob], baza + '.pdf', { type: 'application/pdf' })];
    } else {
      // numer w nazwie = numer strony z listy, pliki układają się w folderze po kolei
      stan.pliki = plikiJpg(baza);
    }
  } catch (e) {
    zaslona(null);
    return blad(pdf ? 'Nie udało się utworzyć PDF. Spróbuj ponownie.' : 'Nie udało się przygotować JPG. Spróbuj ponownie.');
  }
  zaslona(null);
  const mb = (stan.pliki.reduce((a, f) => a + f.size, 0) / 1048576).toFixed(1).replace('.', ',');
  $('#z-tytul-gotowe').textContent = pdf ? '✅ PDF gotowy' : `✅ JPG gotowe (${stan.pliki.length})`;
  $('#z-opis').textContent = pdf
    ? `${stan.pliki[0].name}, ${strony.length} str., ${mb} MB${haslo ? ', zabezpieczony hasłem' : ''}.`
    : `${stan.pliki.length === 1 ? stan.pliki[0].name : stan.pliki[0].name + ' … ' + stan.pliki[stan.pliki.length - 1].name}, razem ${mb} MB.`;
  $('#z-udostepnij').textContent = pdf ? '📤 Zapisz w Plikach / wyślij' : '📤 Zapisz w Zdjęciach / Plikach / wyślij';
  $('#z-pobierz').textContent = stan.pliki.length > 1 ? `⬇️ Pobierz pliki (${stan.pliki.length})` : '⬇️ Pobierz plik';
  $('#z-gotowe').hidden = false;
  $('#z-udostepnij').hidden = !(navigator.canShare && navigator.canShare({ files: stan.pliki }));
  $('#z-gotowe').scrollIntoView({ behavior: 'smooth' });
});

$('#z-udostepnij').addEventListener('click', async () => {
  if (!stan.pliki) return;
  try { await navigator.share({ files: stan.pliki }); stan.zapisano = true; } catch (e) { /* anulowano */ }
});

$('#z-pobierz').addEventListener('click', async () => {
  if (!stan.pliki) return;
  await pobierzPliki(stan.pliki);
  stan.zapisano = true;
});

function wyczysc() {
  for (const s of stan.strony) if (s.mini) URL.revokeObjectURL(s.mini);
  stan.strony = []; stan.pliki = null; stan.zapisano = true;
  $('#z-nazwa').value = ''; $('#z-haslo1').value = ''; $('#z-haslo2').value = '';
  $('#z-haslo-wl').checked = false; $('#z-haslo-box').hidden = true; $('#z-gotowe').hidden = true;
  rysujListe();
  pokaz('lista');
}

$('#z-wyczysc').addEventListener('click', () => {
  if (!confirm('Usunąć wszystkie zeskanowane strony z pamięci? Upewnij się, że plik jest zapisany.')) return;
  wyczysc();
  toast('Wyczyszczono. Możesz skanować kolejny dokument.');
});
$('#z-wroc').addEventListener('click', () => pokaz('lista'));

// ---------- SKANOWANIE NA ŻYWO ----------
// Podgląd z aparatu w aplikacji: kartka szukana kilka razy na sekundę i obrysowana na zielono.
// Gdy ramka stoi nieruchomo ok. 1 s, zdjęcie robi się samo. Kolejna strona dopiero po zmianie kartki.
// Obraz z aparatu nie opuszcza telefonu, jak wszystko inne w tej aplikacji.

// ---------- PODGLĄD STRONY ----------
// pełny ekran z gotową stroną w pełnej rozdzielczości: sprawdzenie ostrości bez wchodzenia w edycję

const Podglad = (() => {
  let s = null, url = null, dopas = 0, skala = 1;
  const el = $('#podglad'), img = $('#pg-img'), pole = $('#pg-pole');

  function ustawSkale(k, sx, sy) {
    // k = 1: cała strona w oknie; większe = powiększenie (do rozdzielczości pliku x2)
    const max = Math.max(1, (s.w / dopas) * 2);
    const stara = skala;
    skala = Math.min(max, Math.max(1, k));
    if (sx == null) sx = pole.clientWidth / 2;
    if (sy == null) sy = pole.clientHeight / 2;
    const px = pole.scrollLeft + sx, py = pole.scrollTop + sy;
    img.style.width = Math.round(dopas * skala) + 'px';
    const r = skala / stara;
    pole.scrollLeft = px * r - sx;
    pole.scrollTop = py * r - sy;
  }

  function pokazStrone(nowa) {
    s = nowa;
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(s.wynik);
    img.src = url;
    const i = stan.strony.indexOf(s), n = stan.strony.length;
    $('#pg-nr').textContent = `Str. ${i + 1} z ${n}`;
    $('#pg-wstecz').disabled = i <= 0;
    $('#pg-dalej').disabled = i >= n - 1;
    dopas = Math.min(pole.clientWidth - 8, (pole.clientHeight - 8) * s.w / s.h);
    skala = 1; img.style.width = Math.round(dopas) + 'px';
    pole.scrollTop = 0; pole.scrollLeft = 0;
  }

  function otworz(strona) {
    if (!strona || !strona.wynik) return;
    el.hidden = false;
    pokazStrone(strona);
  }

  function zamknij() {
    el.hidden = true; img.removeAttribute('src');
    if (url) URL.revokeObjectURL(url);
    url = null; s = null;
  }

  const krok = (d) => { const i = stan.strony.indexOf(s) + d; if (stan.strony[i]) pokazStrone(stan.strony[i]); };
  $('#pg-zamknij').addEventListener('click', zamknij);
  $('#pg-wstecz').addEventListener('click', () => krok(-1));
  $('#pg-dalej').addEventListener('click', () => krok(1));
  $('#pg-kadr').addEventListener('click', () => {
    const x = s; zamknij();
    if (!x) return;
    if (document.querySelector('#ekran-kamera.active')) $('#kam-gotowe').click();
    otworzEdytor(x);
  });

  // podwójne dotknięcie: powiększ w to miejsce albo wróć do całej strony
  let ostatni = 0;
  pole.addEventListener('click', (e) => {
    const t = Date.now();
    if (t - ostatni < 320) {
      const r = pole.getBoundingClientRect();
      ustawSkale(skala > 1.05 ? 1 : Math.max(2.5, s.w / dopas), e.clientX - r.left, e.clientY - r.top);
      ostatni = 0;
    } else ostatni = t;
  });

  // dwa palce: płynne powiększanie; jeden palec przy całej stronie: przesunięcie w bok = następna strona
  let d0 = 0, k0 = 1, startX = null;
  const dyst = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  pole.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) { d0 = dyst(e.touches); k0 = skala; startX = null; }
    else if (e.touches.length === 1 && skala <= 1.05) startX = e.touches[0].clientX;
  }, { passive: true });
  pole.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2 && d0) {
      e.preventDefault();
      const r = pole.getBoundingClientRect();
      const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
      ustawSkale(k0 * dyst(e.touches) / d0, cx, cy);
    }
  }, { passive: false });
  pole.addEventListener('touchend', (e) => {
    if (e.touches.length < 2) d0 = 0;
    if (startX !== null && e.changedTouches.length) {
      const dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) > 70) krok(dx < 0 ? 1 : -1);
      startX = null;
    }
  });
  window.addEventListener('resize', () => { if (s) pokazStrone(s); });

  return { otworz, zamknij, otwarty: () => !el.hidden };
})();

$('#kam-mini').addEventListener('click', () => {
  const s = stan.strony.find((x) => String(x.id) === $('#kam-mini').dataset.id) || stan.strony[stan.strony.length - 1];
  Podglad.otworz(s);
});

const Kamera = (() => {
  const POCHYL = 0.07;        // dopuszczalna różnica długości przeciwległych boków ramki (telefon równolegle do kartki)
  const STABILNIE_MS = 900;   // tyle ramka musi stać w miejscu przed auto-zdjęciem
  const RUCH = 0.02;          // dopuszczalne drganie rogu między klatkami (ułamek kadru)
  let strumien = null, petlaT = null, zajety = false;
  let ramka = null, stabilnaOd = 0, uzbrojony = true, brakOd = 0, wzorzec = null;
  let auto = true;
  try { auto = localStorage.getItem('rm-skaner-auto') !== '0'; } catch (e) {}
  const video = $('#kam-video'), maly = document.createElement('canvas');

  const dostepna = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  async function otworz() {
    if (!dostepna()) { $('#in-aparat').click(); return; }
    pokaz('kamera');
    status('Uruchamiam aparat…');
    try {
      strumien = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 4032 }, height: { ideal: 3024 } }
      });
    } catch (e) {
      zamknij();
      toast('Brak dostępu do aparatu. Otwieram zwykły aparat.', 3000);
      $('#in-aparat').click();
      return;
    }
    video.srcObject = strumien;
    try { await video.play(); } catch (e) {}
    await new Promise((r) => { if (video.videoWidth) r(); else video.onloadedmetadata = () => r(); });
    await podkrec();
    $('#kam-pole').style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
    toast(`Aparat: ${video.videoWidth} × ${video.videoHeight}`, 1800);
    ramka = null; stabilnaOd = 0; uzbrojony = true; brakOd = 0; wzorzec = null;
    rysujAuto(); licznik();
    petla();
  }

  // najwyższa rozdzielczość i ciągły autofokus, jakie daje aparat (iPhone domyślnie daje mniej)
  async function podkrec() {
    const tor = strumien && strumien.getVideoTracks()[0];
    if (!tor || !tor.getCapabilities) return;
    try {
      const cap = tor.getCapabilities(), war = {};
      if (cap.width && cap.height && cap.width.max > video.videoWidth) { war.width = { ideal: cap.width.max }; war.height = { ideal: cap.height.max }; }
      if (cap.focusMode && cap.focusMode.includes('continuous')) war.advanced = [{ focusMode: 'continuous' }];
      if (Object.keys(war).length) {
        await tor.applyConstraints(war);
        await new Promise((r) => setTimeout(r, 400));
      }
    } catch (e) {}
  }

  const czekajKlatke = () => new Promise((r) => {
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => r());
    else setTimeout(r, 50);
  });

  // ostrość wycinka kartki: wariancja laplasjanu (im większa, tym ostrzejsze litery)
  function ostrosc(c) {
    const w = c.width, h = c.height, d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const g = new Float32Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
    let s = 0, s2 = 0, n = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      s += l; s2 += l * l; n++;
    }
    return n ? s2 / n - (s / n) ** 2 : 0;
  }

  // kilka kolejnych klatek w pełnej rozdzielczości, zostaje najostrzejsza (bez poruszenia i z trafionym fokusem)
  async function najostrzejsza(hint, ile = 8) {
    const vw = video.videoWidth, vh = video.videoHeight, sk = Math.min(1, 4032 / Math.max(vw, vh));
    const best = Skan.plotno(vw * sk, vh * sk), bctx = best.getContext('2d');
    bctx.imageSmoothingQuality = 'high';
    let xs = [0.2, 0.8], ys = [0.2, 0.8];
    if (hint) { xs = hint.map((p) => p[0]); ys = hint.map((p) => p[1]); }
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    // trzy pasy kartki: góra, środek, dół (bez marginesów), w natywnej rozdzielczości wideo
    const sx = (x0 + (x1 - x0) * 0.15) * vw, sw = Math.max(16, (x1 - x0) * 0.7 * vw);
    const sh = Math.max(16, (y1 - y0) * 0.16 * vh);
    const pasy = [0.08, 0.42, 0.76].map((f) => (y0 + (y1 - y0) * f) * vh);
    const pw = Math.min(640, Math.round(sw)), ph = Math.max(16, Math.round(pw * sh / sw));
    const probka = Skan.plotno(pw, ph), pctx = probka.getContext('2d', { willReadFrequently: true });
    let wynik = -1;
    for (let k = 0; k < ile; k++) {
      if (k) await czekajKlatke();
      // liczy się najsłabszy pas: klatka wygrywa tylko wtedy, gdy ostra jest cała kartka
      let o = Infinity;
      for (const sy of pasy) { pctx.drawImage(video, sx, sy, sw, sh, 0, 0, pw, ph); o = Math.min(o, ostrosc(probka)); }
      if (o > wynik) { wynik = o; bctx.drawImage(video, 0, 0, best.width, best.height); }
    }
    return best;
  }

  function zamknij() {
    clearTimeout(petlaT); petlaT = null;
    if (strumien) strumien.getTracks().forEach((t) => t.stop());
    strumien = null; video.srcObject = null;
    pokaz('lista');
    rysujListe();
  }

  function status(t, ok) {
    const el = $('#kam-status'); el.textContent = t; el.classList.toggle('ok', !!ok);
  }

  function licznik() {
    const n = stan.strony.length;
    $('#kam-gotowe').textContent = n ? `Gotowe (${n})` : 'Gotowe';
  }

  function rysujAuto() {
    $('#kam-auto').textContent = auto ? 'Auto: wł.' : 'Auto: wył.';
    $('#kam-auto').classList.toggle('on', auto);
  }

  function rysujRamke(q, postep, krzywo) {
    const w = $('#kam-wielokat');
    if (!q) { w.setAttribute('points', ''); return; }
    w.setAttribute('points', q.map(([x, y]) => `${x},${y}`).join(' '));
    w.style.stroke = krzywo ? '#f59e0b' : '#22c55e';
    w.style.fill = krzywo ? 'rgba(245,158,11,.15)' : `rgba(34,197,94,${0.12 + 0.3 * (postep || 0)})`;
  }

  // telefon pochylony nad kartką: dalsza krawędź wychodzi krótsza i nieostra (mała głębia ostrości z bliska).
  // Zwraca podpowiedź albo null, gdy telefon leży równolegle.
  function pochylenie(q) {
    const vw = video.videoWidth, vh = video.videoHeight;
    const d = (a, b) => Math.hypot((a[0] - b[0]) * vw, (a[1] - b[1]) * vh);
    const gora = d(q[0], q[1]), dol = d(q[3], q[2]), lewa = d(q[0], q[3]), prawa = d(q[1], q[2]);
    const pion = gora / dol, poziom = lewa / prawa;
    if (pion < 1 - POCHYL) return 'Góra kartki jest dalej: wyprostuj telefon, trzymaj go równo nad kartką';
    if (pion > 1 + POCHYL) return 'Dół kartki jest dalej: wyprostuj telefon, trzymaj go równo nad kartką';
    if (poziom < 1 - POCHYL) return 'Lewy brzeg jest dalej: wyprostuj telefon, trzymaj go równo nad kartką';
    if (poziom > 1 + POCHYL) return 'Prawy brzeg jest dalej: wyprostuj telefon, trzymaj go równo nad kartką';
    return null;
  }

  // mała szara miniatura kadru: po niej poznajemy, że pod aparatem leży już inna kartka
  function odcisk(c) {
    const m = document.createElement('canvas'); m.width = 24; m.height = 24;
    const x = m.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, 24, 24);
    const d = x.getImageData(0, 0, 24, 24).data, o = new Float32Array(576);
    for (let i = 0; i < 576; i++) o[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    return o;
  }
  const roznica = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };

  function petla() {
    if (!strumien) return;
    if (!zajety && !Podglad.otwarty() && video.videoWidth) {
      const vw = video.videoWidth, vh = video.videoHeight, s = 480 / Math.max(vw, vh);
      maly.width = Math.round(vw * s); maly.height = Math.round(vh * s);
      maly.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, maly.width, maly.height);
      let r = null;
      try { r = Skan.wykryj(maly, true); } catch (e) {}
      const teraz = performance.now();

      // ponowne uzbrojenie auto-zdjęcia: kartka zniknęła z kadru albo leży już inna
      if (!uzbrojony) {
        if (!r) { if (!brakOd) brakOd = teraz; if (teraz - brakOd > 400) uzbrojony = true; } else brakOd = 0;
        if (!uzbrojony && wzorzec && roznica(odcisk(maly), wzorzec) > 14) uzbrojony = true;
      }

      if (r) {
        const ruch = ramka ? Math.max(...r.map((p, i) => Math.hypot(p[0] - ramka[i][0], p[1] - ramka[i][1]))) : 1;
        if (ruch > RUCH) stabilnaOd = teraz;
        // wygładzanie: ramka nie skacze między klatkami
        ramka = ramka && ruch < 0.08 ? r.map((p, i) => [ramka[i][0] * 0.5 + p[0] * 0.5, ramka[i][1] * 0.5 + p[1] * 0.5]) : r;
        const krzywo = pochylenie(ramka);
        if (krzywo) stabilnaOd = teraz; // auto-zdjęcie dopiero, gdy telefon jest równolegle
        const postep = Math.min(1, (teraz - stabilnaOd) / STABILNIE_MS);
        rysujRamke(ramka, auto && uzbrojony ? postep : 0, krzywo && uzbrojony);
        if (!uzbrojony) status('Strona zapisana. Połóż następną kartkę.', true);
        else if (krzywo) status(krzywo);
        else if (auto) status(postep < 1 ? 'Mam kartkę. Nie ruszaj telefonem…' : 'Robię zdjęcie…', true);
        else status('Mam kartkę. Naciśnij spust.', true);
        if (auto && uzbrojony && postep >= 1) { pstryk(); }
      } else {
        ramka = null; stabilnaOd = teraz;
        rysujRamke(null);
        status(uzbrojony ? 'Szukam kartki… Połóż ją na ciemniejszym blacie, całą w kadrze.' : 'Strona zapisana. Połóż następną kartkę.');
      }
    }
    petlaT = setTimeout(petla, 70);
  }

  async function pstryk() {
    if (!strumien || zajety || !video.videoWidth) return;
    zajety = true;
    let hint = ramka && ramka.map((p) => p.slice());
    status('Łapię ostrość…', true);
    let zr = null;
    // Android: prawdziwe zdjęcie z aparatu (pełna matryca); kadr inny niż podgląd, więc rogi szukamy od nowa
    if (window.ImageCapture && strumien.getVideoTracks()[0]) {
      try { zr = await Skan.wczytaj(await new ImageCapture(strumien.getVideoTracks()[0]).takePhoto()); hint = null; } catch (e) { zr = null; }
    }
    if (!zr) zr = await najostrzejsza(hint);
    $('#kam-blysk').classList.remove('blysk'); void $('#kam-blysk').offsetWidth; $('#kam-blysk').classList.add('blysk');
    if (navigator.vibrate) try { navigator.vibrate(30); } catch (e) {}
    uzbrojony = false; brakOd = 0; wzorzec = odcisk(zr);
    status('Zapisuję stronę…', true);
    await oddech();
    try {
      await dodajStrone(zr, hint);
      const s = stan.strony[stan.strony.length - 1];
      $('#kam-mini').src = s.mini; $('#kam-mini').hidden = false; $('#kam-mini').dataset.id = s.id;
      licznik();
      toast(`Strona ${stan.strony.length} zapisana`, 1200);
    } catch (e) {
      toast('Nie udało się zapisać strony. Spróbuj jeszcze raz.');
      uzbrojony = true;
    }
    zwolnij(zr);
    zajety = false;
  }

  $('#kam-spust').addEventListener('click', () => { uzbrojony = true; pstryk(); });
  $('#kam-gotowe').addEventListener('click', zamknij);
  $('#kam-auto').addEventListener('click', () => {
    auto = !auto; rysujAuto();
    try { localStorage.setItem('rm-skaner-auto', auto ? '1' : '0'); } catch (e) {}
  });
  $('#kam-systemowy').addEventListener('click', () => { zamknij(); $('#in-aparat').click(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && strumien) zamknij(); });

  return { otworz, dostepna };
})();

// JPG jednym dotknięciem: od razu arkusz udostępniania iPhone'a ("Zapisz obrazy" = do Zdjęć)
function plikiJpg(baza) {
  return wybrane().map((s) => new File([s.wynik], `${baza} - str ${nr2(stan.strony.indexOf(s) + 1)}.jpg`, { type: 'image/jpeg' }));
}

async function pobierzPliki(pliki) {
  for (const f of pliki) {
    const url = URL.createObjectURL(f), a = document.createElement('a');
    a.href = url; a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (pliki.length > 1) await new Promise((r) => setTimeout(r, 400)); // przeglądarka łapie pliki po kolei
  }
}

$('#btn-jpg').addEventListener('click', () => {
  if (!wybrane().length) return toast('Zaznacz co najmniej jedną stronę.');
  const pliki = plikiJpg(domyslnaNazwa());
  // share() musi pójść od razu w kliknięciu, bez czekania, inaczej iPhone go zablokuje
  if (navigator.canShare && navigator.canShare({ files: pliki })) {
    navigator.share({ files: pliki }).then(() => { stan.zapisano = true; toast('Zapisano'); }).catch(() => {});
  } else {
    pobierzPliki(pliki).then(() => { stan.zapisano = true; });
  }
});

// ---------- PRZYCISKI GŁÓWNE ----------

// główny przycisk: skan na żywo z ramką (najostrzejsza z kilku klatek w pełnej rozdzielczości); zwykły aparat jako zapas
$('#btn-aparat').addEventListener('click', () => Kamera.otworz());
$('#btn-nazywo').addEventListener('click', () => $('#in-aparat').click());
$('#btn-galeria').addEventListener('click', () => $('#in-galeria').click());
$('#btn-pdf').addEventListener('click', () => { stan.format = 'pdf'; otworzZapis(); });
$('#in-aparat').addEventListener('change', async (e) => { await dodajPliki(e.target.files); e.target.value = ''; });
$('#in-galeria').addEventListener('change', async (e) => { await dodajPliki(e.target.files); e.target.value = ''; });
$('#info-btn').addEventListener('click', () => pokaz('info'));
$('#info-wroc').addEventListener('click', () => pokaz('lista'));

// na komputerze: przeciągnij zdjęcia na okno
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer) dodajPliki(e.dataTransfer.files); });

// ostrzeżenie przed zamknięciem z niezapisanymi stronami
window.addEventListener('beforeunload', (e) => { if (stan.strony.length && !stan.zapisano) { e.preventDefault(); e.returnValue = ''; } });

rysujListe();

// ---------- OFFLINE / AKTUALIZACJE ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  let przeladowano = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // nowa wersja: przeładuj tylko, gdy nie ma zeskanowanych stron (inaczej skany by przepadły)
    if (przeladowano || stan.strony.length) return;
    przeladowano = true; location.reload();
  });
}

// iPhone trzyma aplikację z ekranu głównego w pamięci całymi dniami i nie wczytuje nowej wersji sam.
// Przy każdym powrocie do aplikacji sprawdzamy numer wersji na serwerze; bez stron odświeżamy od razu,
// ze stronami pokazujemy pasek, żeby skany nie przepadły bez pytania.
async function sprawdzWersje() {
  try {
    const t = await (await fetch('app.js?spr=' + Date.now(), { cache: 'no-store' })).text();
    const m = t.match(/const WERSJA = (\d+);/);
    if (!m || +m[1] <= WERSJA) return;
    if (!stan.strony.length) { location.reload(); return; }
    $('#aktualizacja').hidden = false;
  } catch (e) { /* brak zasięgu */ }
}
$('#aktualizacja-btn').addEventListener('click', () => {
  if (stan.strony.length && !stan.zapisano && !confirm('Odświeżenie usunie zeskanowane strony. Zapisz je najpierw jako PDF albo JPG. Odświeżyć mimo to?')) return;
  stan.zapisano = true; location.reload();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) sprawdzWersje(); });
sprawdzWersje();
