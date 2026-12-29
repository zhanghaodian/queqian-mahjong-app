'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.QueqianVoiceParser = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  const SEAT_DEFAULTS = ['东', '南', '西', '北'];
  const SEAT_ALIASES = [
    ['东家', '冬家', '懂家', '董家', '动家', '东风', '东位', '一号', '1号', '第1家', '第一家', '东'],
    ['南家', '男家', '难家', '兰家', '蓝家', '南风', '南位', '二号', '2号', '第2家', '第二家', '南'],
    ['西家', '吸家', '息家', '希家', '溪家', '稀家', '洗家', '喜家', '西风', '西位', '三号', '3号', '第3家', '第三家', '西'],
    ['北家', '被家', '背家', '杯家', '贝家', '备家', '北风', '北位', '四号', '4号', '第4家', '第四家', '北']
  ];

  const PLAYER_TOKENS = ['__PA__', '__PB__', '__PC__', '__PD__'];
  const PLAYER_TOKEN_RE = /__P([A-D])__/g;

  // Negative & positive verb sets (including common Mandarin Web Speech ASR homophones)
  // Safe because player names are tokenized into __PA__..__PD__ BEFORE sign detection.
  const NEG_WORDS_RE = /(减|剪|捡|检|简|碱|扣|抠|输|书|数|叔|舒|殊|疏|负|付|赔|出|少|掉|丢|欠|退)/;
  const POS_WORDS_RE = /(加|嘉|佳|赢|盈|营|迎|银|英|应|影|硬|收|正|得|进|多|赚|拿|胡|和)/;
  const NEG_CHARS = ['-', '减', '剪', '捡', '检', '简', '扣', '抠', '输', '书', '数', '叔', '舒', '殊', '疏', '负', '付', '赔', '出', '少', '掉', '丢', '欠'];
  const POS_CHARS = ['+', '加', '嘉', '佳', '赢', '盈', '营', '迎', '银', '英', '应', '影', '硬', '收', '正', '得', '进', '多', '赚', '拿', '胡'];

  const CN_DIGITS = {
    '零': 0, '〇': 0, '一': 1, '幺': 1, '二': 2, '两': 2, '俩': 2, '兩': 2,
    '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9
  };

  function tokenLetterToIdx(letter) {
    return letter.charCodeAt(0) - 65;
  }

  function chineseNumToInt(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (/^\d+$/.test(s)) return parseInt(s, 10);

    let total = 0;
    let current = 0;
    let seenUnit = false;

    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch in CN_DIGITS) {
        current = CN_DIGITS[ch];
      } else if (ch === '十') {
        seenUnit = true;
        total += (current === 0 ? 1 : current) * 10;
        current = 0;
      } else if (ch === '百') {
        seenUnit = true;
        total += (current === 0 ? 1 : current) * 100;
        current = 0;
      } else if (ch === '千') {
        seenUnit = true;
        total += (current === 0 ? 1 : current) * 1000;
        current = 0;
      } else {
        return null;
      }
    }

    if (!seenUnit && s.length > 1) {
      let digits = '';
      for (const ch of s) {
        if (!(ch in CN_DIGITS)) return null;
        digits += String(CN_DIGITS[ch]);
      }
      return parseInt(digits, 10);
    }

    return total + current;
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function buildPlayerAliases(players) {
    const list = [];
    const seenPerSeat = [new Set(), new Set(), new Set(), new Set()];
    const allNames = (players || []).slice(0, 4).map((p, idx) => ({
      idx,
      name: String((p && p.name) || `${SEAT_DEFAULTS[idx]}家`).trim(),
      seat: String((p && p.seat) || SEAT_DEFAULTS[idx]).trim()
    }));

    const addAlias = (idx, alias, priority) => {
      const clean = String(alias || '').trim();
      if (!clean || seenPerSeat[idx].has(clean)) return;
      seenPerSeat[idx].add(clean);
      list.push({ idx, alias: clean, priority, len: clean.length });
    };

    allNames.forEach(({ idx, name, seat }) => {
      if (name) {
        addAlias(idx, name, 100);
        if (name.length >= 2 && name.endsWith('家')) {
          addAlias(idx, name.slice(0, -1), 90);
        }
        if (!name.endsWith('家') && name.length <= 6) {
          addAlias(idx, `${name}家`, 95);
        }
      }
      if (seat && seat !== SEAT_DEFAULTS[idx]) {
        addAlias(idx, seat, 70);
        addAlias(idx, `${seat}家`, 75);
      }
    });

    for (let idx = 0; idx < 4; idx++) {
      for (const alias of SEAT_ALIASES[idx]) {
        addAlias(idx, alias, alias.length > 1 ? 60 : 40);
      }
    }

    const aliasCount = new Map();
    for (const item of list) {
      const key = item.alias.toLowerCase();
      if (!aliasCount.has(key)) aliasCount.set(key, new Set());
      aliasCount.get(key).add(item.idx);
    }

    return list
      .filter((item) => aliasCount.get(item.alias.toLowerCase()).size === 1)
      .sort((a, b) => (b.len - a.len) || (b.priority - a.priority));
  }

  function replacePlayersWithTokens(text, players) {
    // Fix ASR quirk where "东家/南家/西家/北家" before a verb is heard as "东加/南加/西加/北加"
    // e.g. "东加输3张" -> "东家输3张", while keeping "东加3张" intact!
    let out = text.replace(/([东南西北男被吸冬])加(?=\s*(?:输|书|数|叔|舒|赢|盈|营|迎|银|英|减|剪|捡|扣|自摸|点炮|放炮|暗杠|明杠|胡|炸胡|给|付|赔|记))/g, '$1家');

    const aliases = buildPlayerAliases(players);
    for (const { idx, alias } of aliases) {
      const pattern = new RegExp(escapeRegExp(alias), 'gi');
      out = out.replace(pattern, (match, offset, fullStr) => {
        const before = fullStr.slice(Math.max(0, offset - 3), offset);
        const after = fullStr.slice(offset + match.length, offset + match.length + 3);
        if (before.includes('__P') || after.startsWith('__')) return match;
        return ` ${PLAYER_TOKENS[idx]} `;
      });
    }
    return out;
  }

  function normalizeNumbersInText(text) {
    const cnNumRe = /[零〇一幺二两俩兩三四五六七八九十百千]+/g;
    return text.replace(cnNumRe, (match) => {
      const val = chineseNumToInt(match);
      return val === null ? match : String(val);
    });
  }

  function normalizeInput(raw) {
    return String(raw || '')
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/[＋]/g, '+')
      .replace(/[－—–]/g, '-')
      .replace(/的/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractFirstNumber(str) {
    const m = str.match(/([+-])?\s*(\d+)/);
    if (!m) return null;
    return {
      signChar: m[1] || null,
      value: parseInt(m[2], 10),
      index: m.index
    };
  }

  function lastIndexOfAny(str, chars) {
    let best = -1;
    for (const ch of chars) {
      const pos = str.lastIndexOf(ch);
      if (pos > best) best = pos;
    }
    return best;
  }

  function formatPlayerNames(players) {
    return [0, 1, 2, 3].map((i) => {
      const p = players && players[i];
      return (p && p.name) ? String(p.name) : `${SEAT_DEFAULTS[i]}家`;
    });
  }

  function parseVoiceScoreCommand(rawText, players) {
    const original = String(rawText || '').trim();
    if (!original) {
      return { error: '请先说出或输入记牌内容' };
    }

    const names = formatPlayerNames(players);
    const cleaned = normalizeInput(original);

    // 1. Undo command
    if (/^(撤销|撤回|取消上一笔|删掉上一笔|重来上一笔|撤销上一笔|撤回上一笔)$/.test(cleaned.replace(/[。！!，,.\s]/g, ''))) {
      return {
        action: 'undo',
        rawText: original,
        summary: '语音指令：撤销上一笔'
      };
    }

    // Tokenize players BEFORE converting Chinese numbers so names like "张三"/"李四" stay intact
    const tokenized = normalizeNumbersInText(replacePlayersWithTokens(cleaned, players))
      .replace(/\s+/g, ' ')
      .trim();

    const mentionedPlayers = [];
    const tokenScanRe = new RegExp(PLAYER_TOKEN_RE.source, 'g');
    let m;
    while ((m = tokenScanRe.exec(tokenized)) !== null) {
      mentionedPlayers.push({ idx: tokenLetterToIdx(m[1]), pos: m.index });
    }

    if (mentionedPlayers.length === 0) {
      return {
        error: '没有识别到具体玩家，请带上方位（东/南/西/北）或玩家昵称，例如「东家赢3张，南家输3张」'
      };
    }

    const deltas = [0, 0, 0, 0];
    const touched = new Set();

    // 2. Self-draw / Concealed Kong (1 vs 3): "东家自摸3张" / "北家暗杠2张"
    const isSelfDraw = /(自摸|暗杠|暗槓|补杠|巴杠)/.test(tokenized);
    if (isSelfDraw && new Set(mentionedPlayers.map((p) => p.idx)).size === 1) {
      const winnerIdx = mentionedPlayers[0].idx;
      const numInfo = extractFirstNumber(tokenized.slice(mentionedPlayers[0].pos + 6));
      if (!numInfo || numInfo.value <= 0) {
        return { error: '识别到了自摸/暗杠，但没有听清具体张数或分数，请再说一次数字' };
      }
      const isTotal = /(共|总共|一共|合计)/.test(tokenized);
      const perPlayer = (isTotal && numInfo.value % 3 === 0) ? (numInfo.value / 3) : numInfo.value;
      for (let i = 0; i < 4; i++) {
        deltas[i] = i === winnerIdx ? perPlayer * 3 : -perPlayer;
        touched.add(i);
      }
      const label = /暗杠|暗槓/.test(tokenized) ? '暗杠' : (/补杠|巴杠/.test(tokenized) ? '补杠' : '自摸');
      return {
        action: 'score',
        mode: 'zimo',
        rawText: original,
        deltas,
        touched: Array.from(touched),
        loserForWheel: null,
        ambiguousUnsigned: false,
        summary: `🎙️ ${names[winnerIdx]} ${label}，收 +${perPlayer * 3}，其余三家各 -${perPlayer}`
      };
    }

    // 3. Split by punctuation first so 2-player transfers stay intact ("南家给东家3张，西家给东家2张")
    const rawPunctClauses = tokenized
      .split(/[，,。；;、\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const transferResults = [];
    const remainingClauses = [];

    for (const clause of rawPunctClauses) {
      const pMatches = [...clause.matchAll(PLAYER_TOKEN_RE)].map((x) => ({
        idx: tokenLetterToIdx(x[1]),
        pos: x.index
      }));
      // A true 2-player transfer (e.g. "南家点炮东家4张", "东家胡南家6张", "西家给北家3张")
      // has NO digit between p1 and p2 — otherwise it is two separate per-player clauses without a comma
      // like "东家赢5张南家输2张"!
      if (pMatches.length === 2) {
        const p1 = pMatches[0].idx;
        const p2 = pMatches[1].idx;
        const between = clause.slice(pMatches[0].pos + 6, pMatches[1].pos);
        const afterP2 = clause.slice(pMatches[1].pos + 6);
        const hasDigitBetween = /\d/.test(between);
        const numInfo = extractFirstNumber(afterP2);

        if (p1 !== p2 && !hasDigitBetween && numInfo && numInfo.value > 0) {
          if (/(点炮|放炮|给|付|赔|点杠|输给|送给|包给)/.test(between)) {
            transferResults.push({ winner: p2, loser: p1, amount: numInfo.value, verb: between.trim() || '给' });
            continue;
          }
          if (/(接炮|胡|赢|盈|营|收|吃|明杠|杠)/.test(between) && !NEG_WORDS_RE.test(afterP2)) {
            transferResults.push({ winner: p1, loser: p2, amount: numInfo.value, verb: between.trim() || '胡' });
            continue;
          }
        }
      }

      // Split space-separated / punctuation-free multi-player clauses
      // (preserve "南家和西家各减2张" when two players share one verb via 和/跟/与)
      const subClauses = /__P[A-D]__\s*(?:和|跟|与|以及|还有)\s*__P[A-D]__/.test(clause)
        ? [clause]
        : clause
          .split(/(?=(?:^|\s)__P[A-D]__)|(?=\s*(?:其余|另外|其他|剩下|剩餘|每[家个人]))/)
          .map((s) => s.trim())
          .filter(Boolean);
      remainingClauses.push(...subClauses);
    }

    if (transferResults.length > 0 && remainingClauses.length === 0) {
      let lastLoser = null;
      const parts = [];
      for (const tr of transferResults) {
        deltas[tr.winner] += tr.amount;
        deltas[tr.loser] -= tr.amount;
        touched.add(tr.winner);
        touched.add(tr.loser);
        lastLoser = tr.loser;
        parts.push(`${names[tr.loser]}→${names[tr.winner]} ${tr.amount}`);
      }
      return {
        action: 'score',
        mode: 'transfer',
        rawText: original,
        deltas,
        touched: Array.from(touched),
        loserForWheel: lastLoser,
        ambiguousUnsigned: false,
        summary: `🎙️ ${parts.join('，')}`
      };
    }

    // 4. Clause-by-clause per-player parsing
    let standaloneWinner = null;
    let standaloneLoser = null;
    let unsignedCount = 0;
    let signedCount = 0;
    let othersDirective = null;
    let allDirective = null;

    for (const tr of transferResults) {
      deltas[tr.winner] += tr.amount;
      deltas[tr.loser] -= tr.amount;
      touched.add(tr.winner);
      touched.add(tr.loser);
      signedCount++;
    }

    const perPlayerEntries = [];

    for (const clause of remainingClauses) {
      const pMatches = [...clause.matchAll(PLAYER_TOKEN_RE)].map((x) => tokenLetterToIdx(x[1]));

      // Handle "其余三家/另外三家/剩下三家各减2张"
      if (pMatches.length === 0 && /(其余|另外|其他|剩下|剩餘)/.test(clause)) {
        const body = clause.replace(/(?:其余|另外|其他|剩下|剩餘)\s*\d*\s*(?:家|个人|人|位)?\s*(?:各|都|每人|每家)?/, '');
        const numInfo = extractFirstNumber(body);
        if (numInfo && numInfo.value >= 0) {
          const isNeg = numInfo.signChar === '-' || NEG_WORDS_RE.test(body);
          const isPos = numInfo.signChar === '+' || POS_WORDS_RE.test(body);
          othersDirective = { sign: isNeg ? -1 : (isPos ? 1 : -1), value: numInfo.value };
        }
        continue;
      }

      // Handle "每家/所有人加2张"
      if (pMatches.length === 0 && /(每家|每人|全员|四家|大家)/.test(clause)) {
        const body = clause.replace(/(?:四家|全员|所有人|大家|每家|每人)\s*(?:各|都|每人|每家)?/, '');
        const numInfo = extractFirstNumber(body);
        if (numInfo && numInfo.value > 0) {
          const isNeg = numInfo.signChar === '-' || NEG_WORDS_RE.test(body);
          allDirective = { sign: isNeg ? -1 : 1, value: numInfo.value };
        }
        continue;
      }

      if (pMatches.length === 0) continue;

      const numInfo = extractFirstNumber(clause);
      if (!numInfo) {
        if (pMatches.length === 1) {
          if (/(点炮|放炮|炸胡|诈胡|诈和|输|书|赔|付|包)/.test(clause)) {
            standaloneLoser = pMatches[0];
          } else if (/(胡|赢|盈|营|胜|收|吃)/.test(clause)) {
            standaloneWinner = pMatches[0];
          }
        }
        continue;
      }

      // Check sign strictly on the text surrounding the number (avoid matching "和" in "南家和西家")
      const clauseNoJoint = clause.replace(/__P[A-D]__\s*(?:和|跟|与|以及|还有)\s*__P[A-D]__/g, '__P_MULTI__');
      const isExplicitNeg = numInfo.signChar === '-' || NEG_WORDS_RE.test(clauseNoJoint);
      const isExplicitPos = numInfo.signChar === '+' || POS_WORDS_RE.test(clauseNoJoint);
      let sign = 1;
      let explicit = true;

      if (isExplicitNeg && !isExplicitPos) {
        sign = -1;
      } else if (isExplicitPos && !isExplicitNeg) {
        sign = 1;
      } else if (isExplicitNeg && isExplicitPos) {
        const prefix = clause.slice(0, numInfo.index);
        const lastNeg = lastIndexOfAny(prefix, NEG_CHARS);
        const lastPos = lastIndexOfAny(prefix, POS_CHARS);
        sign = lastNeg > lastPos ? -1 : 1;
      } else {
        explicit = false;
      }

      for (const pIdx of pMatches) {
        perPlayerEntries.push({ idx: pIdx, value: numInfo.value, sign, explicit });
      }
    }

    if (standaloneWinner !== null && perPlayerEntries.length > 0) {
      let sumPaid = 0;
      for (const entry of perPlayerEntries) {
        if (entry.idx === standaloneWinner) continue;
        const delta = entry.explicit ? (entry.sign * entry.value) : -entry.value;
        deltas[entry.idx] += delta;
        touched.add(entry.idx);
        sumPaid += -delta;
        signedCount++;
      }
      deltas[standaloneWinner] += sumPaid;
      touched.add(standaloneWinner);
    } else if (standaloneLoser !== null && perPlayerEntries.length > 0) {
      let sumWon = 0;
      for (const entry of perPlayerEntries) {
        if (entry.idx === standaloneLoser) continue;
        const delta = entry.explicit ? (entry.sign * entry.value) : entry.value;
        deltas[entry.idx] += delta;
        touched.add(entry.idx);
        sumWon += delta;
        signedCount++;
      }
      deltas[standaloneLoser] -= sumWon;
      touched.add(standaloneLoser);
    } else {
      for (const entry of perPlayerEntries) {
        deltas[entry.idx] += entry.sign * entry.value;
        touched.add(entry.idx);
        if (entry.explicit) signedCount++;
        else unsignedCount++;
      }
    }

    if (othersDirective) {
      const baseSet = touched.size > 0
        ? new Set(touched)
        : new Set(standaloneWinner !== null ? [standaloneWinner] : (standaloneLoser !== null ? [standaloneLoser] : []));
      if (baseSet.size > 0 && baseSet.size < 4) {
        let othersSum = 0;
        for (let i = 0; i < 4; i++) {
          if (!baseSet.has(i)) {
            const d = othersDirective.sign * othersDirective.value;
            deltas[i] += d;
            touched.add(i);
            othersSum += d;
            signedCount++;
          }
        }
        if (baseSet.size === 1) {
          const singleIdx = Array.from(baseSet)[0];
          if (deltas[singleIdx] === 0) {
            deltas[singleIdx] = -othersSum;
            touched.add(singleIdx);
          }
        }
      }
    }

    if (allDirective) {
      for (let i = 0; i < 4; i++) {
        deltas[i] += allDirective.sign * allDirective.value;
        touched.add(i);
      }
    }

    if (deltas.every((d) => d === 0)) {
      return {
        error: '没识别出有效的加减张数/分数，试试说「东家赢3张，南家输3张」或「东家自摸2张」'
      };
    }

    const minDelta = Math.min(...deltas);
    const loserForWheel = minDelta < 0 ? deltas.indexOf(minDelta) : null;
    const summaryText = original.length > 28 ? `${original.slice(0, 28)}…` : original;

    return {
      action: 'score',
      mode: 'custom',
      rawText: original,
      deltas,
      touched: Array.from(touched),
      loserForWheel,
      ambiguousUnsigned: unsignedCount > 0 && signedCount === 0,
      summary: `🎙️ 语音记牌：${summaryText}`
    };
  }

  // Pick the best parse across multiple Web Speech API alternatives (maxAlternatives > 1)
  function parseBestAlternative(candidates, players) {
    const list = Array.isArray(candidates) ? candidates : [candidates];
    let best = null;
    let bestScore = -Infinity;

    list.forEach((raw, idx) => {
      const text = String(raw || '').trim();
      if (!text) return;
      const res = parseVoiceScoreCommand(text, players);
      let score = 0;
      if (res.error) {
        score = -100 - idx;
      } else if (res.action === 'undo') {
        score = 80 - idx;
      } else {
        const sum = res.deltas.reduce((a, b) => a + b, 0);
        const touchedCount = (res.touched || []).length;
        score = 100
          + (touchedCount * 20)
          + (res.ambiguousUnsigned ? -15 : 25)
          + (sum === 0 ? 15 : 0)
          - (idx * 2);
      }
      if (score > bestScore) {
        bestScore = score;
        best = res;
      }
    });

    return best || parseVoiceScoreCommand('', players);
  }

  return {
    parseVoiceScoreCommand,
    parseBestAlternative,
    chineseNumToInt
  };
}));
