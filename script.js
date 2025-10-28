const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const state = {
  difficulty: 'easy',
  seed: undefined,
};

const DIFFICULTY_META = {
  easy: { title: 'Лёгкий', depth: 'базовые понятия', complexity: 1 },
  medium: { title: 'Средний', depth: 'применение и анализ', complexity: 2 },
  hard: { title: 'Сложный', depth: 'синтез и обобщение', complexity: 3 },
  expert: { title: 'Эксперт', depth: 'исследование и проектирование', complexity: 4 },
};

const RNG = (seed = Date.now()) => {
  let t = seed >>> 0;
  return {
    next() { t ^= t << 13; t ^= t >>> 17; t ^= t << 5; return (t >>> 0) / 4294967296; },
    pick(list) { return list[Math.floor(this.next() * list.length)]; },
    int(min, max) { return Math.floor(this.next() * (max - min + 1)) + min; },
  };
};

function randomSeed() {
  if (window.crypto && window.crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return arr[0] >>> 0;
  }
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

function shuffleArray(arr, r) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r.next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function shuffleWithCorrect(options, correctIndex, r) {
  const indices = options.map((_, i) => i);
  const shuffledIdx = shuffleArray(indices, r);
  const newOptions = shuffledIdx.map(i => String(options[i]));
  const newCorrectIndex = shuffledIdx.indexOf(correctIndex);
  return { options: newOptions, correctIndex: newCorrectIndex };
}

// Ensure internal consistency of a single task: options, correct answer, hints
function sanitizeTask(base, format, r) {
  const t = { ...base };
  // Normalize hints to array of strings
  if (t.hint && !t.hints) t.hints = [t.hint];
  if (!Array.isArray(t.hints)) t.hints = Array.isArray(t.hint) ? t.hint : (t.hint ? [t.hint] : []);

  // Try to extract explicit correct answer from hints like "Ответ: ..."
  const answerFromHints = [];
  (t.hints || []).forEach(h => {
    const m = String(h).match(/(^|\s)ответ\s*:\s*(.+)$/i);
    if (m && m[2]) answerFromHints.push(m[2].trim());
  });
  if ((format === 'fill' || format === 'open') && answerFromHints.length && !Array.isArray(t.a)) {
    t.a = Array.from(new Set(answerFromHints.map(String)));
  }

  // Multiple-choice normalization
  if (Array.isArray(t.a) && t.a.length && format === 'mcq') {
    // Deduplicate options while preserving first occurrence
    const seen = new Set();
    const opts = [];
    t.a.forEach(o => { const s = String(o); if (!seen.has(s)) { seen.add(s); opts.push(s); } });
    // Fallback: if no correctIndex provided, assume first option is correct in source
    let corr = typeof t.correctIndex === 'number' && t.correctIndex >= 0 && t.correctIndex < opts.length ? t.correctIndex : 0;
    // Shuffle while tracking correct
    const { options, correctIndex } = shuffleWithCorrect(opts, corr, r || RNG(Date.now()));
    t.a = options;
    t.correctIndex = correctIndex;
  }

  return t;
}

function sanitizeTasksBatch(tasks, r) {
  // Sanitize each and remove duplicate questions within batch
  const uniq = new Set();
  const out = [];
  tasks.forEach(t => {
    const st = sanitizeTask(t, t.format, r);
    const key = String(st.q || '').trim();
    if (!key) return;
    if (uniq.has(key)) return;
    uniq.add(key);
    out.push(st);
  });
  return out;
}

// Generic fallback bank
const BANK = {
  mcq: [
    (s, d, r) => {
      const a = r.int(2, 9);
      const b = r.int(2, 9);
      const correct = a + b;
      const pool = new Set([correct]);
  while (pool.size < 6) {
        const delta = r.int(-3, 4);
        const cand = Math.max(0, correct + delta + (delta === 0 ? 1 : 0));
        pool.add(cand);
      }
      const arr = Array.from(pool);
      const { options, correctIndex } = shuffleWithCorrect(arr, arr.indexOf(correct), r);
      return {
        q: `Выберите верный ответ: каково значение выражения ${a} + ${b}?`,
        a: options,
        correctIndex,
        hints: ['Сложите по разрядам', 'Проверьте ответ обратным действием'],
      };
    },
    (s, d, r) => {
      const base = ['22 июня 1941', '1 сентября 1939', '9 мая 1945', '7 ноября 1917'];
      const { options, correctIndex } = shuffleWithCorrect(base, 0, r);
      return {
        q: `Начало Великой Отечественной войны?`,
        a: options,
        correctIndex,
        hints: ['Лето 1941', 'Нападение Германии на СССР'],
      };
    },
  ],
  open: [
    (s, d, r) => ({
      q: `Кратко объясните понятие: ${s.topic || 'осмос'}.`,
      hints: ['Определите явление', 'Приведите пример из жизни или опыта'],
    }),
    (s, d, r) => ({
      q: `Решите задачу и запишите ответ: ${r.int(10,50)} − ${r.int(1,9)} = ?`,
      hints: ['Выполните вычитание по разрядам', 'Проверьте результат сложением'],
    }),
  ],
  fill: [
    (s, d, r) => ({
      q: `Заполните пропуск: H₂O — это ________.`,
      hints: ['Формула воды', 'Ответ: «вода»'],
    }),
    (s, d, r) => ({
      q: `Вставьте слово: Площадь прямоугольника равна _____.`,
      hints: ['Вспомните формулу площади', 'Ответ: «a × b»'],
    }),
  ],
};

// Subject/topic specific bank (representative coverage, extensible)
const SUBJECT_BANK = {
  'математика': {
    topics: {
      'счет': {
        mcq: [ (s,d,r) => { const a = r.int(1,9); const b = r.int(1,9); const correct = a + b; const pool = new Set([correct]); while (pool.size < 6) { const delta = r.int(-5, 6); const cand = Math.max(0, correct + delta + (delta === 0 ? 1 : 0)); pool.add(cand); } const arr = Array.from(pool).map(String); const sh = shuffleWithCorrect(arr, arr.indexOf(String(correct)), r); return { q: `Сколько будет ${a} + ${b}?`, a: sh.options, correctIndex: sh.correctIndex, hints: ['Сложите по разрядам','Проверка: вычитание'] }; } ],
        open: [ (s,d,r) => ({ q: `Разложите число ${r.int(10,99)} на десятки и единицы.`, hints: ['Например, 47 = 40 + 7','Назовите количество десятков и единиц'] }) ],
        fill: [ (s,d,r) => ({ q: `Заполните: 9 + __ = 10`, hints: ['Сколько не хватает до 10?','Ответ: 1'] }) ],
      },
      'дроби': {
        mcq: [ (s,d,r) => { const base = ['2/3','3/5','равны','нельзя сравнить','5/8','4/7']; const sh = shuffleWithCorrect(base, 0, r); return { q: `Какая дробь больше: 2/3 или 3/5?`, a: sh.options, correctIndex: sh.correctIndex, hints: ['Приведите к общему знаменателю','Сравните числители'] }; } ],
        open: [ (s,d,r) => ({ q: `Сократите дробь ${2*r.int(2,9)}/${2*r.int(2,9)}.`, hints: ['Найдите общий делитель','Разделите числитель и знаменатель на НОД'] }) ],
        fill: [ (s,d,r) => ({ q: `Заполните: 1/2 = __/4`, hints: ['Умножьте числитель и знаменатель','Ответ: 2'] }) ],
      },
      'квадратные уравнения': {
        mcq: [ (s,d,r) => { const base = ['0','1','2','бесконечно','комплексных два','зависит от b']; const sh = shuffleWithCorrect(base, 1, r); return { q: `Сколько корней имеет уравнение x²+4x+4=0?`, a: sh.options, correctIndex: sh.correctIndex, hints: ['Δ=b²−4ac','4²−16=0, значит один корень'] }; } ],
        open: [ (s,d,r) => ({ q: `Решите уравнение x²−${2*r.int(2,6)}x=0.`, hints: ['Вынесите x за скобки','Найдите корни из произведения'] }) ],
        fill: [ (s,d,r) => ({ q: `Заполните: (x+3)² = x² + __x + 9`, hints: ['Формула квадрата суммы','Ответ: 6'] }) ],
      },
      'геометрия. площади': {
        mcq: [ (s,d,r) => { const base = ['a·b','(a·h)/2','πr²','2πr','(a+b)·h/2','(a·b·sinC)/2']; const sh = shuffleWithCorrect(base, 1, r); return { q: `Формула площади треугольника?`, a: sh.options, correctIndex: sh.correctIndex, hints: ['Основание и высота','Половина произведения'] }; } ],
        open: [ (s,d,r) => ({ q: `Найдите площадь круга радиуса ${r.int(2,9)}.`, hints: ['S=πr²','Подставьте r'] }) ],
        fill: [ (s,d,r) => ({ q: `Заполните: Sпрям = __`, hints: ['Произведение сторон','Ответ: a·b'] }) ],
      },
      'умножение': {
        mcq: [ (s,d,r) => { const max = d==='easy'?9:d==='medium'?15:d==='hard'?30:100; const a=r.int(2,max), b=r.int(2,max); const correct=a*b; const pool=new Set([correct]); while(pool.size<6){ pool.add(Math.max(0, correct + r.int(-10,15))); } const arr=Array.from(pool).map(String); const sh=shuffleWithCorrect(arr, arr.indexOf(String(correct)), r); return { q: d==='easy'?`Сколько будет: ${a} × ${b}?`: d==='medium'?`Посчитайте произведение: ${a} · ${b}`: d==='hard'?`Вычислите быстро: ${a} × ${b}`:`Обоснуйте ход вычислений: ${a}×${b}`, a: sh.options, correctIndex: sh.correctIndex, hints: [d==='easy'?'Таблица умножения':'Разложите множители', 'Используйте свойства умножения'] }; } ],
        open: [ (s,d,r) => ({ q: d==='easy'?`Что значит «умножить на 2»?`: d==='medium'?`Чем умножение отличается от деления?`: d==='hard'?`Поясните связь сложения и умножения.`:`Приведите практическую задачу на умножение.`, hints: ['Иллюстрируйте примером'] }) ],
        fill: [ (s,d,r) => ({ q: d==='easy'?`5 × __ = 25`:`__ × 6 = 42`, hints: [d==='easy'?'Ответ: 5':'Ответ: 7'] }) ],
      },
      'арифметика': {
        mcq: [ (s,d,r) => { const exprs = d==='easy'? ['2+2','3+4','5+3','6+1'] : d==='medium'? ['5×5','25−5','15+10','10×3'] : d==='hard'? ['100−60','70+19','10×10','14×4'] : ['125÷5','12×12','200−75','33+67']; const answers = exprs.map(e=>{ try { return String(Function(`return (${e.replace(/÷/g,'/').replace(/×/g,'*')})`)()); } catch { return '0'; } }); const distractors = d==='easy'? ['3','6'] : d==='medium'? ['10','28'] : d==='hard'? ['44','120'] : ['20','150']; const pool = Array.from(new Set([...answers, ...distractors])); const correctIdx = 0; const sh = shuffleWithCorrect(pool, correctIdx, r); return { q: `Чему равно ${exprs[0]}?`, a: sh.options, correctIndex: sh.correctIndex, hints: ['Подсчитайте вручную'] }; } ],
        open: [ (s,d,r) => ({ q: 'Чем отличается целое и дробное число?', hints: ['Дробная часть','Десятичная запятая'] }) ],
        fill: [ (s,d,r) => ({ q: 'Заполните: 2 + 3 = __', hints: ['Ответ: 5'] }) ],
      },
    },
  },
  'русский язык': {
    topics: {
      'орфография': {
        mcq: [ (s,d,r) => { const base = ['травА','берёза','веснА','молокО']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Выберите слово с безударной гласной в корне.', a: sh.options, correctIndex: sh.correctIndex, hints: ['Сравните ударение','Проверьте однокоренные слова'] }; } ],
        open: [ (s,d,r) => ({ q: 'Объясните правило написания «жи-ши».', hints: ['Пишется с И','Исключения отсутствуют'] }) ],
        fill: [ (s,d,r) => ({ q: 'Вставьте букву: ж..раф', hints: ['Правило «жи-ши»','Ответ: и'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['лЕстница','стакан','окнО','землЯ']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Где безударная гласная в корне?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Проверьте ударение','Подберите проверочное слово'] }; } ],
        open: [ (s,d,r) => ({ q: 'Когда пишется «о»/«а» после шипящих в корне?', hints: ['Под ударением — О','Без ударения — А (кроме исключений)'] }) ],
        fill: [ (s,d,r) => ({ q: 'Вставьте букву: ш..колад', hints: ['Шипящая + о/а','Ответ: о'] }) ],
      },
      'пунктуация': {
        mcq: [ (s,d,r) => { const base = ['Я пришёл( ) когда стемнело','Я пришёл когда( ) стемнело','Я( ) пришёл когда стемнело','Запятая не нужна']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Где нужна запятая?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Придаточное предложение','Запятая перед «когда»'] }; } ],
        open: [ (s,d,r) => ({ q: 'Поясните постановку запятых в сложном предложении.', hints: ['Главная и придаточная части','Союзы и союзные слова'] }) ],
        fill: [ (s,d,r) => ({ q: 'Расставьте знаки: Я ушёл( ) но вернусь', hints: ['Противительный союз','Запятая перед «но»'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['Если будет тепло( ) мы поедем','Если будет тепло( ) то мы поедем','Если( ) будет тепло мы поедем','Запятая не нужна']; const sh = shuffleWithCorrect(base, 1, r); return { q: 'Где нужна запятая?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Сложноподчинённое','Запятая перед «то» при корреляции'] }; } ],
        open: [ (s,d,r) => ({ q: 'Когда ставится запятая при однородных членах?', hints: ['Без союзов и с повторяющимися союзами','Не ставится при «и» одиночном'] }) ],
        fill: [ (s,d,r) => ({ q: 'Расставьте знаки: Он устал( ) но доволен', hints: ['Противительный союз «но»','Ответ: запятая'] }) ],
      },
    },
  },
  'история': {
    topics: {
      'древний мир': {
        mcq: [ (s,d,r) => { const base = ['Мемфис','Афины','Рим','Вавилон']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Столицей Древнего Египта был(а)...', a: sh.options, correctIndex: sh.correctIndex, hints: ['Долина Нила','Древнейший центр власти'] }; } ],
        open: [ (s,d,r) => ({ q: 'Кратко опишите роль Нила для Египта.', hints: ['Орошение','Торговля и транспорт'] }) ],
        fill: [ (s,d,r) => ({ q: 'Фараон — это _____ Египта.', hints: ['Верховный правитель','Ответ: правитель/царь'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['Пирамиды','Колизей','Парфенон','Стоунхендж']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'К какому памятнику относится Гиза?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Египет','Гробницы фараонов'] }; } ],
        open: [ (s,d,r) => ({ q: 'Назовите достижения Месопотамии.', hints: ['Письменность клинопись','Города-государства'] }) ],
        fill: [ (s,d,r) => ({ q: 'Река, на берегах которой возник Египет — ____.', hints: ['Северо-Восточная Африка','Ответ: Нил'] }) ],
      },
      'россия xx век': {
        mcq: [ (s,d,r) => { const base = ['22 июня 1941','1 сентября 1939','7 ноября 1917','9 мая 1945']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Начало Великой Отечественной войны?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Лето 1941','Нападение Германии'] }; } ],
        open: [ (s,d,r) => ({ q: 'Объясните причины индустриализации в СССР.', hints: ['Экономическая отсталость','Военно-промышленные задачи'] }) ],
        fill: [ (s,d,r) => ({ q: 'Окончание войны в Европе — __ ____ 1945.', hints: ['День Победы','Ответ: 9 мая'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['НЭП','Коллективизация','Гласность','Перестройка']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Политика 1920-х по оживлению экономики:', a: sh.options, correctIndex: sh.correctIndex, hints: ['Частичный рынок','1921–1928'] }; } ],
        open: [ (s,d,r) => ({ q: 'Причины распада СССР кратко.', hints: ['Кризис экономики','Национальные противоречия'] }) ],
        fill: [ (s,d,r) => ({ q: 'Лидер СССР в период ВОВ — И. В. ____.', hints: ['Генсек','Ответ: Сталин'] }) ],
      },
      'средние века': {
        mcq: [ (s,d,r) => { const base = ['1066','1492','1242','1380']; const idx = d==='easy'?0:d==='medium'?1:d==='hard'?2:3; const q = d==='easy'?'Год битвы при Гастингсе?':d==='medium'?'Когда Колумб открыл Америку?':d==='hard'?'Когда Александр Невский победил на Чудском озере?':'Год Куликовской битвы?'; const sh = shuffleWithCorrect(base, idx, r); return { q, a: sh.options, correctIndex: sh.correctIndex, hints: ['Хронология ключевых событий'] }; } ],
        open: [ (s,d,r) => ({ q: 'Назовите значимое событие средневековья.', hints: ['Крестовые походы','Падение Рима'] }) ],
        fill: [ (s,d,r) => ({ q: 'Столица Византии — ____.', hints: ['Константин Великий','Ответ: Константинополь'] }) ],
      },
      'древняя греция': {
        mcq: [ (s,d,r) => { const base = ['Афины','Рим','Спарта','Вавилон']; const sh = shuffleWithCorrect(base, 0, r); return { q: d==='easy'?'Столица древнегреческой демократии?':'Какой греческий полис был соперником Афин?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Полисы Эллады'] }; } ],
        open: [ (s,d,r) => ({ q: 'Что такое остракизм?', hints: ['Изгнание голосованием','Черепки — «острака»'] }) ],
        fill: [ (s,d,r) => ({ q: 'Эпос «Илиада» приписывают поэту ____.', hints: ['Древняя Греция','Ответ: Гомер'] }) ],
      },
    },
  },
  'биология': {
    topics: {
      'клетка': {
        mcq: [ (s,d,r) => { const base = ['Ядро','Митохондрия','Рибосома','Аппарат Гольджи']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Органоид, содержащий ДНК:', a: sh.options, correctIndex: sh.correctIndex, hints: ['Генетический материал','Контроль деления'] }; } ],
        open: [ (s,d,r) => ({ q: 'Опишите функции митохондрий.', hints: ['Энергетический обмен','АТФ'] }) ],
        fill: [ (s,d,r) => ({ q: 'Основной материал наследственности — ____.', hints: ['Нуклеиновая кислота','Ответ: ДНК'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['Рибосома','Лизосома','Центриоль','Жгутик']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Где происходит синтез белка?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Трансляция','мРНК → белок'] }; } ],
        open: [ (s,d,r) => ({ q: 'Различия прокариот и эукариот.', hints: ['Наличие ядра','Размер и органоиды'] }) ],
        fill: [ (s,d,r) => ({ q: 'Передатчик наследственной информации — ____.', hints: ['Нуклеиновая кислота','Ответ: ДНК/РНК'] }) ],
      },
      'эволюция': {
        mcq: [ (s,d,r) => { const base = ['Ч. Дарвин','Г. Мендель','Л. Пастер','И. Павлов']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Автор теории естественного отбора:', a: sh.options, correctIndex: sh.correctIndex, hints: ['19 век','Эволюция видов'] }; } ],
        open: [ (s,d,r) => ({ q: 'Объясните роль мутаций в эволюции.', hints: ['Источник изменчивости','Материал для отбора'] }) ],
        fill: [ (s,d,r) => ({ q: 'Естественный отбор — это ______ наиболее приспособленных.', hints: ['Отбор/выживание','Ответ: выживание'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['Дрейф генов','Сцепление с полом','Пенетрация','Экспрессия']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Случайные изменения частот аллелей — это...', a: sh.options, correctIndex: sh.correctIndex, hints: ['Малые популяции','Случайность'] }; } ],
        open: [ (s,d,r) => ({ q: 'Факторы эволюции у Дарвина.', hints: ['Наследственность','Естественный отбор, борьба за существование'] }) ],
        fill: [ (s,d,r) => ({ q: 'Единица эволюции — ____.', hints: ['Группа особей','Ответ: популяция'] }) ],
      },
    },
  },
  'физика': {
    topics: {
      'механика': {
        mcq: [ (s,d,r) => { const base = ['Ньютон','Джоуль','Ватт','Паскаль']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Единица силы в СИ:', a: sh.options, correctIndex: sh.correctIndex, hints: ['F=ma','Обозначение N'] }; } ],
        open: [ (s,d,r) => ({ q: `Рассчитайте путь при v=${r.int(2,10)} м/с за t=${r.int(2,10)} с.`, hints: ['S=v·t','Подставьте значения'] }) ],
        fill: [ (s,d,r) => ({ q: 'Формула второго закона Ньютона: F = ___.', hints: ['Произведение массы и ускорения','Ответ: m·a'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['м/с','м','Н','Па']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Единица скорости в СИ:', a: sh.options, correctIndex: sh.correctIndex, hints: ['Путь/время','Секунда, метр'] }; } ],
        open: [ (s,d,r) => ({ q: 'Что такое ускорение? Дайте определение.', hints: ['Изменение скорости','За единицу времени'] }) ],
        fill: [ (s,d,r) => ({ q: 'Импульс p = m · __.', hints: ['Скорость','Ответ: v'] }) ],
      },
      'электричество': {
        mcq: [ (s,d,r) => { const base = ['Ом','Вольт','Ампер','Кулон']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Единица сопротивления:', a: sh.options, correctIndex: sh.correctIndex, hints: ['Закон Ома','Обозначение Ω'] }; } ],
        open: [ (s,d,r) => ({ q: 'Объясните зависимость тока от напряжения и сопротивления.', hints: ['I=U/R','Прямая и обратная пропорциональность'] }) ],
        fill: [ (s,d,r) => ({ q: 'Закон Ома: I = __/R', hints: ['Ток прямо пропорционален напряжению','Ответ: U'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['Параллельное','Последовательное','Смешанное','Нет соединения']; const sh = shuffleWithCorrect(base, 1, r); return { q: 'Какое соединение при одном токе во всех элементах?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Ток одинаков','Суммируются сопротивления'] }; } ],
        open: [ (s,d,r) => ({ q: 'Что такое электрическая мощность?', hints: ['P=U·I','Работа за единицу времени'] }) ],
        fill: [ (s,d,r) => ({ q: 'Ед. изм. мощности — ___.', hints: ['СИ','Ответ: Вт'] }) ],
      },
      'оптика': {
        mcq: [ (s,d,r) => { const base = ['Отражение','Преломление','Дифракция','Интерференция']; const idx = d==='easy'?0:d==='medium'?1:2; const q = d==='easy'?'Что происходит при отражении света от зеркала?':d==='medium'?'Как называется изгибание луча света на границе сред?':'Какое явление даёт радужные полосы на CD?'; const sh = shuffleWithCorrect(base, idx, r); return { q, a: sh.options, correctIndex: sh.correctIndex, hints: ['Волновые явления','Граница раздела сред'] }; } ],
        open: [ (s,d,r) => ({ q: 'Поясните явление радуги.', hints: ['Дисперсия света','Капли воды — призмы'] }) ],
        fill: [ (s,d,r) => ({ q: 'Скорость света максимальна в ____.', hints: ['Вакуум','Ответ: вакууме'] }) ],
      },
      'термодинамика': {
        mcq: [ (s,d,r) => { const base = ['Температура','Давление','Объём','Плотность']; const idx = d==='easy'?0:1; const sh = shuffleWithCorrect(base, idx, r); return { q: 'Что характеризует среднюю кинетическую энергию частиц?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Тепловое движение','Кельвины'] }; } ],
        open: [ (s,d,r) => ({ q: 'Чем отличается теплоёмкость от температуры?', hints: ['Разные величины','Теплоёмкость зависит от массы'] }) ],
        fill: [ (s,d,r) => ({ q: 'SI-единица температуры — ____.', hints: ['Ответ: Кельвин'] }) ],
      },
    },
  },
  'химия': {
    topics: {
      'химические реакции': {
        mcq: [ (s,d,r) => { const base = ['Экзотермическая','Эндотермическая','Ионная','Обменная']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Реакция горения — это...', a: sh.options, correctIndex: sh.correctIndex, hints: ['Выделяется тепло','С участием кислорода'] }; } ],
        open: [ (s,d,r) => ({ q: 'Объясните принцип сохранения массы в реакции.', hints: ['Закон Лавуазье','Сумма масс реагентов и продуктов'] }) ],
        fill: [ (s,d,r) => ({ q: 'Кислород в формуле воды — элемент __.', hints: ['H2O','Ответ: O'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['Катализатор','Растворитель','Ингибитор','Основание']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Вещество, ускоряющее реакцию и не расходующееся:', a: sh.options, correctIndex: sh.correctIndex, hints: ['Снижает энергию активации','Не входит в состав продукта'] }; } ],
        open: [ (s,d,r) => ({ q: 'Примеры окислительно-восстановительных реакций.', hints: ['Перенос электронов','Изменение степеней окисления'] }) ],
        fill: [ (s,d,r) => ({ q: 'Ион H+ — это ____.', hints: ['Кислотность','Ответ: протон'] }) ],
      },
      'периодическая система': {
        mcq: [ (s,d,r) => { const base = ['Д. Менделеев','И. Ньютон','М. Кюри','Н. Бор']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Кто создал Периодическую систему?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Российский химик','XIX век'] }; } ],
        open: [ (s,d,r) => ({ q: 'Как меняются свойства элементов в периоде?', hints: ['Слева направо','Увеличение электроотрицательности'] }) ],
        fill: [ (s,d,r) => ({ q: 'Атомный номер — число ______ в ядре.', hints: ['Протоны','Ответ: протонов'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['Период','Группа','Ряд','Семейство']; const sh = shuffleWithCorrect(base, 1, r); return { q: 'Вертикальная колонка таблицы — это...', a: sh.options, correctIndex: sh.correctIndex, hints: ['Одинаковое число валентных электронов','Вертикаль'] }; } ],
        open: [ (s,d,r) => ({ q: 'Почему атомный радиус уменьшается в периоде?', hints: ['Рост заряда ядра','Сильнее притяжение электронов'] }) ],
        fill: [ (s,d,r) => ({ q: 'Основная частица ядра с положительным зарядом — ____.', hints: ['+1','Ответ: протон'] }) ],
      },
    },
  },
  'география': {
    topics: {
      'материки и океаны': {
        mcq: [ (s,d,r) => { const base = ['Тихий','Атлантический','Индийский','Северный Ледовитый']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Самый большой океан:', a: sh.options, correctIndex: sh.correctIndex, hints: ['Площадь крупнейшая','На карте — слева'] }; } ],
        open: [ (s,d,r) => ({ q: 'Объясните различия между материком и островом.', hints: ['Размер и геология','Примеры: Евразия и Гренландия'] }) ],
        fill: [ (s,d,r) => ({ q: 'Столица Франции — _____.', hints: ['Европа','Ответ: Париж'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['Эверест','Килиманджаро','Эльбрус','Монблан']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Высшая вершина мира:', a: sh.options, correctIndex: sh.correctIndex, hints: ['Гималаи','8848 м'] }; } ],
        open: [ (s,d,r) => ({ q: 'Почему пустыни формируются у тропиков?', hints: ['Субтропические антициклоны','Малое увлажнение'] }) ],
        fill: [ (s,d,r) => ({ q: 'Самая длинная река Африки — ____.', hints: ['Северо-Восток','Ответ: Нил'] }) ],
      },
    },
  },
  'информатика': {
    topics: {
      'алгоритмы': {
        mcq: [ (s,d,r) => { const base = ['O(log n)','O(n)','O(n²)','O(1)']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Сложность бинарного поиска:', a: sh.options, correctIndex: sh.correctIndex, hints: ['Деление пополам','Логарифмический рост'] }; } ],
        open: [ (s,d,r) => ({ q: 'Опишите разницу между массивом и списком.', hints: ['Непрерывная память','Доступ по индексу vs. узлы'] }) ],
        fill: [ (s,d,r) => ({ q: 'В Питоне списки обозначаются ____.', hints: ['Квадратные скобки','Ответ: []'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['Стабильная сортировка','Быстрая сортировка','Пирамидальная сортировка','Пузырьковая сортировка']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Какая сортировка сохраняет порядок равных элементов?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Стабильность','Слияние — стабильна'] }; } ],
        open: [ (s,d,r) => ({ q: 'Критерии выбора структуры данных.', hints: ['Сложности операций','Объём памяти и паттерны доступа'] }) ],
        fill: [ (s,d,r) => ({ q: 'Стэк работает по принципу ____.', hints: ['LIFO/FIFO?','Ответ: LIFO'] }) ],
      },
      'логика': {
        mcq: [ (s,d,r) => { const base = ['false','true','undefined','error']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Значение выражения true AND false:', a: sh.options, correctIndex: sh.correctIndex, hints: ['AND — конъюнкция','Оба должны быть истинны'] }; } ],
        open: [ (s,d,r) => ({ q: 'Объясните отличие «if» и «while».', hints: ['Условие vs. цикл','Повторение до ложности условия'] }) ],
        fill: [ (s,d,r) => ({ q: 'NOT true = ____.', hints: ['Логическое отрицание','Ответ: false'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['true','false','error','undefined']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Значение true OR false:', a: sh.options, correctIndex: sh.correctIndex, hints: ['OR — дизъюнкция','Хотя бы одно истинно'] }; } ],
        open: [ (s,d,r) => ({ q: 'Когда уместна ветвь else?', hints: ['Взаимоисключающие ветви','Полное покрытие случаев'] }) ],
        fill: [ (s,d,r) => ({ q: 'XOR true,true = ____.', hints: ['Исключающее ИЛИ','Ответ: false'] }) ],
      },
    },
  },
  'литература': {
    topics: {
      'жанры': {
        mcq: [ (s,d,r) => { const base = ['Роман в стихах','Поэма','Повесть','Драма']; const sh = shuffleWithCorrect(base, 0, r); return { q: '«Евгений Онегин» — это...', a: sh.options, correctIndex: sh.correctIndex, hints: ['А. С. Пушкин','Лиро-эпический жанр'] }; } ],
        open: [ (s,d,r) => ({ q: 'Кратко охарактеризуйте образ Онегина.', hints: ['Лишний человек','Черты характера и поступки'] }) ],
        fill: [ (s,d,r) => ({ q: 'Автор «Капитанской дочки» — ____.', hints: ['Русский классик','Ответ: Пушкин'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['Повесть','Роман','Поэма','Новелла']; const sh = shuffleWithCorrect(base, 0, r); return { q: '«Капитанская дочка» — это...', a: sh.options, correctIndex: sh.correctIndex, hints: ['Прозаический жанр','Небольшая форма'] }; } ],
        open: [ (s,d,r) => ({ q: 'Опишите черты реализма в русской литературе.', hints: ['Типичность','Правдивость, внимание к деталям'] }) ],
        fill: [ (s,d,r) => ({ q: 'Автор «Мёртвых душ» — Н. В. ____.', hints: ['Гоголь','Ответ: Гоголь'] }) ],
      },
    },
  },
  'английский язык': {
    topics: {
      'грамматика (present tenses)': {
        mcq: [ (s,d,r) => { const base = ['plays','play','is play','playing']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Выберите корректный вариант: He ___ tennis on Sundays.', a: sh.options, correctIndex: sh.correctIndex, hints: ['3-е лицо ед. числа','Окончание -s'] }; } ],
        open: [ (s,d,r) => ({ q: 'Объясните разницу Present Simple и Present Continuous.', hints: ['Регулярность vs процесс сейчас','Формы глагола'] }) ],
        fill: [ (s,d,r) => ({ q: 'They ____ watching a movie now.', hints: ['Continuous','Ответ: are'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['is reading','reads','read','is read']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'She ___ a book at the moment.', a: sh.options, correctIndex: sh.correctIndex, hints: ['Continuous сейчас','to be + V-ing'] }; } ],
        open: [ (s,d,r) => ({ q: 'Когда употребляется Present Simple?', hints: ['Регулярные действия','Факты и расписания'] }) ],
        fill: [ (s,d,r) => ({ q: 'He ___ to school every day.', hints: ['Present Simple','Ответ: goes'] }) ],
      },
    },
  },
  'обществознание': {
    topics: {
      'экономика': {
        mcq: [ (s,d,r) => { const base = ['Труд, земля, капитал','Спрос, предложение, цена','Деньги, банки, биржи','План, отчёт, контроль']; const sh = shuffleWithCorrect(base, 0, r); return { q: 'Основные факторы производства:', a: sh.options, correctIndex: sh.correctIndex, hints: ['Классика','Три базовых ресурса'] }; } ],
        open: [ (s,d,r) => ({ q: 'Дайте определение рыночной экономике.', hints: ['Свобода выбора','Конкуренция и частная собственность'] }) ],
        fill: [ (s,d,r) => ({ q: 'Спрос — это ______ покупателей.', hints: ['Готовность и способность','Ответ: потребность/желание'] }) ],
        // extra
        mcq: [ (s,d,r) => { const base = ['Монополия','Совершенная конкуренция','Олигополия','Монопсония']; const sh = shuffleWithCorrect(base, 1, r); return { q: 'Где на рынке много продавцов и один тип товара?', a: sh.options, correctIndex: sh.correctIndex, hints: ['Ценополучатель','Большое число фирм'] }; } ],
        open: [ (s,d,r) => ({ q: 'Роль государства в смешанной экономике.', hints: ['Регулирование','Соцфункции и стабилизация'] }) ],
        fill: [ (s,d,r) => ({ q: 'Издержки, не зависящие от объёма — ____.', hints: ['Фиксированные','Ответ: постоянные'] }) ],
      },
    },
  },
};

function normalize(str) {
  return (str || '').toLowerCase().replace(/[ё]/g, 'е').trim();
}

function findSubjectAndTopic(subjectText, topicText) {
  const subjNorm = normalize(subjectText);
  const topicNorm = normalize(topicText);
  // Exact subject match
  if (SUBJECT_BANK[subjNorm]) {
    const topics = SUBJECT_BANK[subjNorm].topics;
    const keys = Object.keys(topics);
    let bestKey = keys.find(k => k === topicNorm) || keys.find(k => topicNorm && k.includes(topicNorm)) || keys.find(k => topicNorm && topicNorm.includes(k));
    return { subject: subjNorm, topicKey: bestKey || keys[0] };
  }
  // Fuzzy subject: contains
  const subjKeys = Object.keys(SUBJECT_BANK);
  const foundSubj = subjKeys.find(k => subjNorm && (k.includes(subjNorm) || subjNorm.includes(k)));
  if (foundSubj) {
    const topics = SUBJECT_BANK[foundSubj].topics;
    const keys = Object.keys(topics);
    let bestKey = keys.find(k => k === topicNorm) || keys.find(k => topicNorm && k.includes(topicNorm)) || keys.find(k => topicNorm && topicNorm.includes(k));
    return { subject: foundSubj, topicKey: bestKey || keys[0] };
  }
  return { subject: null, topicKey: null };
}

const DIFFICULTY_RULES = {
  easy: { steps: 1, requireMultipleChoice: false, numericRange: [1, 10] },
  medium: { steps: 2, requireMultipleChoice: true, numericRange: [5, 50] },
  hard: { steps: 3, requireMultipleChoice: true, numericRange: [10, 200] },
  expert: { steps: 4, requireMultipleChoice: false, numericRange: [50, 1000] },
};

function buildPrompt(settings, difficultyKey) {
  const meta = DIFFICULTY_META[difficultyKey];
  const rules = DIFFICULTY_RULES[difficultyKey];
  const parts = [];
  parts.push(`Уровень: ${meta.title} — фокус: ${meta.depth}.`);
  if (settings.constraints) parts.push(`Ограничения: ${settings.constraints}.`);
  parts.push(`Шагов рассуждения: ${rules.steps}. Диапазон чисел: ${rules.numericRange[0]}–${rules.numericRange[1]}.`);
  return parts.join(' ');
}

function pickSourceGenerators(settings, format, r) {
  const { subject, topicKey } = findSubjectAndTopic(settings.subject, settings.topic);
  if (subject && topicKey) {
    const node = SUBJECT_BANK[subject].topics[topicKey];
    if (node && node[format] && node[format].length) return node[format];
  }
  return BANK[format];
}

function generateTask(settings, format, difficultyKey, r) {
  const source = pickSourceGenerators(settings, format, r);
  // To increase variety within a batch, shuffle and cycle by an internal index
  if (!generateTask._cache) generateTask._cache = {};
  const key = `${format}|${settings.subject}|${settings.topic}`;
  if (!generateTask._cache[key] || generateTask._cache[key].length !== source.length) {
    generateTask._cache[key] = shuffleArray(source, r);
    generateTask._cache[key]._idx = 0;
  }
  const arr = generateTask._cache[key];
  const fn = arr[arr._idx % arr.length];
  arr._idx++;
  const base = fn(settings, difficultyKey, r);

  // Difficulty modifiers
  const rules = DIFFICULTY_RULES[difficultyKey];
  const stepsText = rules.steps > 1 ? ` Требуется решение в ${rules.steps} шагах.` : '';
  const mcqHint = rules.requireMultipleChoice ? ' Ответ представьте как вариант из списка.' : '';

  const merged = {
    ...base,
    q: base.q + stepsText + mcqHint,
    meta: buildPrompt(settings, difficultyKey),
    format,
  };
  return sanitizeTask(merged, format, r);
}

function render(tasks) {
  const list = $('#result');
  const meta = $('#meta');
  list.innerHTML = '';
  const metaText = tasks.length ? tasks[0].meta : '';
  meta.textContent = metaText;
  // Save snapshot for later verification helpers
  window.__lastTasks__ = tasks;
  const savedAnswers = loadAnswers();
  tasks.forEach((t, i) => {
    const li = document.createElement('li');
    const title = document.createElement('div');
    title.style.fontWeight = '600';
    title.style.marginBottom = '4px';
    title.textContent = `Задание ${i + 1} • ${DIFFICULTY_META[state.difficulty].title} • ${t.format.toUpperCase()}`;

    const q = document.createElement('div');
    q.textContent = t.q;

    const hintWrap = document.createElement('div');
    hintWrap.style.marginTop = '8px';
    const hintBtn = document.createElement('button');
    hintBtn.className = 'btn btn--subtle';
    hintBtn.type = 'button';
    hintBtn.textContent = 'Показать подсказку';
    hintBtn.style.padding = '6px 10px';
    hintBtn.style.fontSize = '12px';
    const hintText = document.createElement('div');
    hintText.style.color = 'var(--muted)';
    hintText.style.fontSize = '12px';
    hintText.style.marginTop = '6px';
    let hintIndex = 0;
    const hints = Array.isArray(t.hints) ? t.hints : (t.hint ? [t.hint] : []);
    hintBtn.disabled = hints.length === 0;
    hintBtn.addEventListener('click', () => {
      if (hintIndex < hints.length) {
        hintText.textContent = `Подсказка: ${hints[hintIndex]}`;
        hintIndex += 1;
        hintBtn.textContent = hintIndex < hints.length ? 'Ещё подсказка' : 'Все подсказки показаны';
        if (hintIndex >= hints.length) hintBtn.disabled = true;
      }
    });
    hintWrap.appendChild(hintBtn);
    hintWrap.appendChild(hintText);

    // Answer UI
    const answer = document.createElement('div');
    answer.className = 'answer';
    const label = document.createElement('div');
    label.className = 'answer__label';
    label.textContent = 'Ваш ответ:';
    answer.appendChild(label);

    const key = makeAnswerKey(i);

    if (t.a && t.a.length) {
      const ul = document.createElement('ul');
      ul.style.marginTop = '8px';
      t.a.forEach((opt, idx) => {
        const liOpt = document.createElement('li');
        liOpt.textContent = `${String.fromCharCode(65 + idx)}. ${opt}`;
        ul.appendChild(liOpt);
      });
      const mcqWrap = document.createElement('div');
      mcqWrap.className = 'answer__mcq';
      t.a.forEach((opt, idx) => {
        const id = `q${i}_opt${idx}`;
        const row = document.createElement('label');
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = `q${i}`;
        radio.value = String(idx);
        radio.id = id;
        if (savedAnswers[key] && savedAnswers[key].type === 'mcq' && savedAnswers[key].value === String(idx)) radio.checked = true;
        radio.addEventListener('change', () => {
          const correct = typeof t.correctIndex === 'number' ? String(t.correctIndex) : undefined;
          persistAnswer(key, { type: 'mcq', value: String(idx), correct });
          // Visual feedback
          mcqWrap.querySelectorAll('label').forEach(l => l.classList.remove('is-correct','is-wrong'));
          if (correct !== undefined) {
            const chosen = idx;
            const correctIdx = Number(correct);
            const labels = Array.from(mcqWrap.querySelectorAll('label'));
            if (labels[correctIdx]) labels[correctIdx].classList.add('is-correct');
            if (labels[chosen] && chosen !== correctIdx) labels[chosen].classList.add('is-wrong');
          }
        });
        const span = document.createElement('span');
        span.textContent = ` ${String.fromCharCode(65 + idx)}. ${opt}`;
        row.appendChild(radio);
        row.appendChild(span);
        mcqWrap.appendChild(row);
      });
      li.appendChild(title);
      li.appendChild(q);
      li.appendChild(ul);
      answer.appendChild(mcqWrap);
      li.appendChild(hintWrap);
      li.appendChild(answer);
    } else {
      // fill or open
      if (t.format === 'fill') {
        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = 'Введите недостающее слово/значение';
        const prev = savedAnswers[key];
        if (prev && prev.type === 'fill') input.value = prev.value;
        input.addEventListener('input', () => {
          persistAnswer(key, { type: 'fill', value: input.value });
          validateOpenFill(input, t);
        });
        answer.appendChild(input);
      } else {
        const ta = document.createElement('textarea');
        ta.placeholder = 'Опишите решение кратко или подробно';
        const prev = savedAnswers[key];
        if (prev && prev.type === 'open') ta.value = prev.value;
        ta.addEventListener('input', () => {
          persistAnswer(key, { type: 'open', value: ta.value });
          validateOpenFill(ta, t);
        });
        answer.appendChild(ta);
      }
      li.appendChild(title);
      li.appendChild(q);
      li.appendChild(hintWrap);
      li.appendChild(answer);
    }
    list.appendChild(li);
  });
}

function makeAnswerKey(index) {
  const settings = readSettings();
  return `${settings.subject || 'any'}|${settings.topic || 'any'}|${state.difficulty}|${index}`;
}

function loadAnswers() {
  try { return JSON.parse(localStorage.getItem('taskAnswers') || '{}'); } catch { return {}; }
}

function persistAnswer(key, value) {
  const all = loadAnswers();
  all[key] = value;
  localStorage.setItem('taskAnswers', JSON.stringify(all));
}

function normalizeAnswer(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

function validateOpenFill(el, task) {
  el.classList.remove('is-correct','is-wrong');
  if (!task) return;
  // If task provides explicit answers array (even for fill/open), accept any match
  if (Array.isArray(task.a) && task.a.length) {
    const variants = task.a.map(x => normalizeAnswer(x));
    const val = normalizeAnswer(el.value);
    if (!val) return;
    if (variants.includes(val)) el.classList.add('is-correct'); else el.classList.add('is-wrong');
  }
}

function readSettings() {
  const selectedSubject = document.querySelector('input[name="subjectRadio"]:checked');
  return {
    subject: selectedSubject ? selectedSubject.value : '',
    topic: $('#topic').value.trim(),
    count: Math.max(1, Math.min(50, parseInt($('#count').value, 10) || 1)),
    format: $('#format').value,
    constraints: $('#constraints').value.trim(),
  };
}

function generate() {
  const settings = readSettings();
  // Always use a fresh random seed to guarantee различие заданий
  const chosenSeed = randomSeed();
  state.seed = chosenSeed;
  const r = RNG(chosenSeed);
  const formats = settings.format === 'mixed' ? ['mcq', 'open', 'fill'] : [settings.format];
  const fmtOrder = shuffleArray(formats, r);
  let tasks = Array.from({ length: settings.count }, (_, i) => {
    const f = fmtOrder[i % fmtOrder.length];
    return generateTask(settings, f, state.difficulty, r);
  });
  tasks = sanitizeTasksBatch(tasks, r);
  render(tasks);
}

function clearAll() {
  $('#result').innerHTML = '';
  $('#meta').textContent = '';
}

function copyResult() {
  const items = $$('#result li').map(li => li.innerText.trim());
  const text = items.join('\n\n');
  navigator.clipboard.writeText(text).then(() => {
    notify('Содержимое скопировано');
  });
}

function exportJson() {
  const settings = readSettings();
  const r = RNG(state.seed ?? Date.now());
  const formats = settings.format === 'mixed' ? ['mcq', 'open', 'fill'] : [settings.format];
  let tasks = Array.from({ length: settings.count }, (_, i) => {
    const f = formats[i % formats.length];
    return generateTask(settings, f, state.difficulty, r);
  });
  tasks = sanitizeTasksBatch(tasks, r);
  const blob = new Blob([JSON.stringify({ settings, difficulty: state.difficulty, tasks }, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'assignments.json';
  a.click();
  URL.revokeObjectURL(url);
}

function notify(message) {
  const n = document.createElement('div');
  n.textContent = message;
  n.style.position = 'fixed';
  n.style.right = '16px';
  n.style.bottom = '16px';
  n.style.background = 'linear-gradient(180deg, #1f2a56, #11183a)';
  n.style.border = '1px solid var(--border)';
  n.style.color = 'var(--txt)';
  n.style.padding = '10px 12px';
  n.style.borderRadius = '10px';
  n.style.boxShadow = 'var(--shadow)';
  document.body.appendChild(n);
  setTimeout(() => n.remove(), 1500);
}

// UI wiring
window.addEventListener('DOMContentLoaded', () => {
  // Restore persisted settings
  try {
    const persisted = JSON.parse(localStorage.getItem('taskGenSettings') || '{}');
    if (persisted.subject) state.subject = persisted.subject;
    if (persisted.topic) $('#topic').value = persisted.topic;
    if (persisted.count) $('#count').value = persisted.count;
    if (persisted.format) $('#format').value = persisted.format;
    if (persisted.constraints) $('#constraints').value = persisted.constraints;
    if (persisted.seed !== undefined) $('#seed').value = persisted.seed;
    if (persisted.difficulty && DIFFICULTY_META[persisted.difficulty]) {
      state.difficulty = persisted.difficulty;
      $$('.segmented__item').forEach(b => b.classList.toggle('is-active', b.dataset.difficulty === state.difficulty));
    }
  } catch {}

  // Build subject list
  const SUBJECT_OPTIONS = [
    'математика','русский язык','литература','английский язык','история','биология','физика','химия','география','информатика','обществознание'
  ];
  const subjectList = $('#subjectList');
  SUBJECT_OPTIONS.forEach(subj => {
    const label = document.createElement('label');
    label.className = 'subject-item';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'subjectRadio';
    radio.value = subj;
    if ((state.subject && state.subject === subj) || (!state.subject && subj === 'математика')) radio.checked = true;
    radio.addEventListener('change', () => { persist(); generate(); });
    const span = document.createElement('span');
    span.textContent = subj[0].toUpperCase() + subj.slice(1);
    label.appendChild(radio);
    label.appendChild(span);
    subjectList.appendChild(label);
  });

  // Difficulty segmented control
  $$('.segmented__item').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('.segmented__item').forEach(b => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      state.difficulty = btn.dataset.difficulty;
      persist();
      generate();
    });
  });

  $('#generateBtn').addEventListener('click', generate);
  $('#clearBtn').addEventListener('click', clearAll);
  $('#copyBtn').addEventListener('click', copyResult);
  $('#exportJsonBtn').addEventListener('click', exportJson);
  $('#generateAiBtn').addEventListener('click', generateWithAI);
  $('#aiOpenPortalBtn').addEventListener('click', () => {
    window.open('https://platform.openai.com/api-keys', '_blank', 'noopener');
    const s = $('#aiStatus');
    if (s) s.textContent = 'Открылся портал OpenAI для создания ключа.';
  });
  $('#aiShowKeyBtn').addEventListener('click', () => {
    const input = $('#aiKey');
    if (!input) return;
    const btn = $('#aiShowKeyBtn');
    const isPwd = input.type === 'password';
    input.type = isPwd ? 'text' : 'password';
    if (btn) btn.textContent = isPwd ? 'Скрыть' : 'Показать';
  });
  $('#clearAnswersBtn').addEventListener('click', () => {
    localStorage.removeItem('taskAnswers');
    notify('Ответы очищены');
    generate();
  });
  $('#checkAllBtn').addEventListener('click', checkAll);
  $('#showCorrectBtn').addEventListener('click', showAllCorrect);
  $('#shuffleSeedBtn').addEventListener('click', () => {
    const newSeed = Date.now();
    state.seed = newSeed;
    $('#seed').value = String(newSeed);
    persist();
    generate();
  });

  // Force dark theme only
  localStorage.removeItem('theme');
  document.body.classList.remove('light');

  // Winter toggle with flakes background
  const winterToggle = $('#winterToggle');
  const winterOn = localStorage.getItem('winter') === 'on';
  if (winterOn) {
    document.body.classList.add('winter');
    ensureSnow();
    winterToggle.checked = true;
  }
  winterToggle.addEventListener('change', () => {
    const on = winterToggle.checked;
    document.body.classList.toggle('winter', on);
    localStorage.setItem('winter', on ? 'on' : 'off');
    if (on) ensureSnow(); else removeSnow();
  });

  // Remove festive helpers if present in codebase
  removeGarland();

  // Remove legacy snow state (edges/caps) if was enabled earlier
  localStorage.removeItem('snow');
  removeEdgeSnow();
  ensurePanelSnowCaps(false);

  // Persist inputs on change
  ['#topic', '#count', '#format', '#constraints', '#seed'].forEach(sel => {
    const el = $(sel);
    el && el.addEventListener('input', persist);
    el && el.addEventListener('change', persist);
  });

  // Restore AI settings
  try {
    const ai = JSON.parse(localStorage.getItem('aiSettings') || '{}');
    if (ai.key) $('#aiKey').value = ai.key;
    if (ai.model) $('#aiModel').value = ai.model;
    if (ai.enabled) $('#aiEnabled').checked = true;
  } catch {}
  ['#aiKey', '#aiModel', '#aiEnabled'].forEach(sel => {
    const el = $(sel);
    el && el.addEventListener('input', persistAI);
    el && el.addEventListener('change', persistAI);
  });
});

function persist() {
  const settings = readSettings();
  const seedVal = $('#seed')?.value;
  const toStore = {
    ...settings,
    seed: seedVal === '' ? undefined : Number(seedVal),
    difficulty: state.difficulty,
  };
  localStorage.setItem('taskGenSettings', JSON.stringify(toStore));
}

function persistAI() {
  const ai = {
    key: $('#aiKey')?.value || '',
    model: $('#aiModel')?.value || 'gpt-4o-mini',
    enabled: $('#aiEnabled')?.checked || false,
  };
  localStorage.setItem('aiSettings', JSON.stringify(ai));
}

async function generateWithAI() {
  const aiStatus = $('#aiStatus');
  const ai = JSON.parse(localStorage.getItem('aiSettings') || '{}');
  if (!ai.enabled) { aiStatus.textContent = 'Включите «Использовать ИИ»'; return; }
  if (!ai.key) { aiStatus.textContent = 'Укажите OpenAI API Key'; return; }

  const settings = readSettings();
  aiStatus.textContent = 'ИИ генерирует…';
  $('#generateAiBtn').disabled = true;
  try {
    const noise = randomSeed();
    const prompt = buildPrompt(settings, state.difficulty) + `\nТребуется создать ${settings.count} заданий. Форматы: ${settings.format}. Тема: ${settings.topic || 'любой фокус'} предмета ${settings.subject || 'любой'}. Верни JSON-массив с объектами: {q, format, a? (для mcq), hints?[]}. Перемешай порядок заданий. Randomizer:${noise}.`;
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${ai.key}`,
      },
      body: JSON.stringify({
        model: ai.model || 'gpt-4o-mini',
        messages: [
          { role: 'system', content: 'Ты помощник для генерации учебных заданий. Отвечай строго в JSON.' },
          { role: 'user', content: prompt }
        ],
        temperature: 1.0,
        response_format: { type: 'json_object' }
      })
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    let text = data?.choices?.[0]?.message?.content || '[]';
    // Expecting either array or object with tasks
    let parsed = [];
    try { parsed = JSON.parse(text); } catch { parsed = JSON.parse(text || '[]'); }
    if (!Array.isArray(parsed)) parsed = parsed.tasks || [];
    let tasks = (parsed || []).map(x => sanitizeTask({
      q: x.q || '—',
      format: x.format || (settings.format === 'mixed' ? 'open' : settings.format),
      a: Array.isArray(x.a) ? x.a : undefined,
      hints: Array.isArray(x.hints) ? x.hints : undefined,
      meta: buildPrompt(settings, state.difficulty)
    }, x.format || (settings.format === 'mixed' ? 'open' : settings.format), RNG(noise)));
    // Shuffle tasks client-side as well to guarantee random order each run and drop duplicates
    tasks = sanitizeTasksBatch(shuffleArray(tasks, RNG(randomSeed())), RNG(noise));
    if (tasks.length === 0) throw new Error('Пустой ответ ИИ');
    render(tasks);
    aiStatus.textContent = 'Готово';
  } catch (e) {
    aiStatus.textContent = `Ошибка ИИ: ${e.message || e}`;
  } finally {
    $('#generateAiBtn').disabled = false;
  }
}

function ensureSnow() {
  if (document.querySelector('.snow')) return;
  const layer = document.createElement('div');
  layer.className = 'snow';
  const count = 60;
  for (let i = 0; i < count; i++) {
    const flake = document.createElement('div');
    flake.className = 'snowflake';
    flake.textContent = '❄';
    const size = 10 + Math.random() * 14; // px
    flake.style.left = `${Math.random() * 100}vw`;
    flake.style.fontSize = `${size}px`;
    const fall = 8 + Math.random() * 10; // s
    flake.style.animationDuration = `${fall}s`;
    flake.style.animationDelay = `${Math.random() * 8}s`;
    layer.appendChild(flake);
  }
  document.body.appendChild(layer);
}

function removeSnow() {
  const layer = document.querySelector('.snow');
  if (layer) layer.remove();
}

function readRenderedTasks() {
  // Build a lightweight snapshot from DOM + saved answers
  const answers = loadAnswers();
  const tasks = [];
  $$('#result > li').forEach((li, i) => {
    const key = makeAnswerKey(i);
    const ans = answers[key];
    // try to reconstruct minimal info
    const options = Array.from(li.querySelectorAll('.answer__mcq label span')).map(s => s.textContent.replace(/^\s*[A-D]\.\s*/, ''));
    tasks.push({ idx: i, key, answer: ans, options });
  });
  return tasks;
}

function checkAll() {
  const tasks = readRenderedTasks();
  let correct = 0, total = 0;
  tasks.forEach(t => {
    if (!t.answer) return;
    if (t.answer.type === 'mcq') {
      total += 1;
      const chosen = Number(t.answer.value);
      const corr = Number(t.answer.correct);
      const mcqWrap = $$('#result > li')[t.idx].querySelector('.answer__mcq');
      if (mcqWrap) {
        mcqWrap.querySelectorAll('label').forEach(l => l.classList.remove('is-correct','is-wrong'));
        const labels = Array.from(mcqWrap.querySelectorAll('label'));
        if (!Number.isNaN(corr) && labels[corr]) labels[corr].classList.add('is-correct');
        if (!Number.isNaN(chosen) && chosen !== corr && labels[chosen]) labels[chosen].classList.add('is-wrong');
      }
      if (!Number.isNaN(corr) && chosen === corr) correct += 1;
    } else if (t.answer.type === 'fill' || t.answer.type === 'open') {
      const li = $$('#result > li')[t.idx];
      const el = t.answer.type === 'fill' ? li.querySelector('input[type="text"]') : li.querySelector('textarea');
      if (!el) return;
      const rawTask = findTaskByIndex(t.idx);
      total += 1;
      validateOpenFill(el, rawTask);
      if (rawTask && Array.isArray(rawTask.a)) {
        const ok = rawTask.a.map(normalizeAnswer).includes(normalizeAnswer(el.value));
        if (ok) correct += 1;
      }
    }
  });
  const box = $('#scoreBox');
  if (box) box.textContent = `Баллы: ${correct} / ${total}`;
}

function showAllCorrect() {
  const tasks = readRenderedTasks();
  tasks.forEach(t => {
    const li = $$('#result > li')[t.idx];
    if (t.answer && t.answer.type === 'mcq') {
      const mcqWrap = li.querySelector('.answer__mcq');
      if (mcqWrap && typeof t.answer.correct !== 'undefined') {
        const labels = Array.from(mcqWrap.querySelectorAll('label'));
        const corr = Number(t.answer.correct);
        labels.forEach(l => l.classList.remove('is-correct','is-wrong'));
        if (!Number.isNaN(corr) && labels[corr]) labels[corr].classList.add('is-correct');
      }
    } else {
      // For open/fill try to show the first acceptable answer if exists
      const rawTask = findTaskByIndex(t.idx);
      if (rawTask && Array.isArray(rawTask.a) && rawTask.a.length) {
        const hintDiv = li.querySelector('.answer');
        if (hintDiv) {
          const info = document.createElement('div');
          info.className = 'meta';
          info.textContent = `Правильный ответ: ${rawTask.a[0]}`;
          hintDiv.appendChild(info);
        }
      }
    }
  });
}

function findTaskByIndex(idx) {
  // We can reuse last rendered tasks by re-generating deterministically with the same state seed
  // But since we now use randomSeed each time, store a minimal snapshot on render
  return (window.__lastTasks__ && window.__lastTasks__[idx]) || null;
}

// setSeason removed

function ensureGarland() {
  if (document.querySelector('.garland')) return;
  const g = document.createElement('div');
  g.className = 'garland';
  const palette = ['b1','b2','b3','b4','b5'];
  for (let i = 0; i < 24; i++) {
    const b = document.createElement('div');
    b.className = 'bulb ' + palette[i % palette.length];
    g.appendChild(b);
  }
  const header = document.querySelector('.app__header');
  header && header.appendChild(g);
}

function removeGarland() {
  const g = document.querySelector('.garland');
  g && g.remove();
}

function ensureEdgeSnow() {
  if (!document.querySelector('.snow-edge.header')) {
    const seH = document.createElement('div');
    seH.className = 'snow-edge header';
    const header = document.querySelector('.app__header');
    header && header.appendChild(seH);
  }
  if (!document.querySelector('.snow-edge.footer')) {
    const seF = document.createElement('div');
    seF.className = 'snow-edge footer';
    const footer = document.querySelector('.app__footer');
    footer && footer.appendChild(seF);
  }
}

function removeEdgeSnow() {
  document.querySelectorAll('.snow-edge').forEach(n => n.remove());
}

function ensurePanelSnowCaps(on) {
  document.querySelectorAll('.panel').forEach(p => {
    if (on) p.classList.add('snow-cap'); else p.classList.remove('snow-cap');
  });
}


