import { match as pinyinMatch, pinyin } from 'pinyin-pro';
import fuzzysort from 'fuzzysort';

/* ==========================================================================
   ServerPilot 统一搜索引擎（基于开源 pinyin-pro + fuzzysort）
   能力：
   1. 中文全拼 / 首字母简拼 / 混合拼 / 模糊音（平翘舌、前后鼻音）匹配与精准高亮
   2. 英文 / IP / 镜像名 / 符号的 Sublime 级模糊子序列匹配与打分排序
   3. 类 Minecraft / JEI 风格的 `@` 模块前缀与连字符组合模糊前缀（如 @docker / @ssh / @s-d jia）
   ========================================================================== */

const MODULES = [
  {
    id: "ssh",
    label: "SSH",
    badge: "@ssh",
    desc: "SSH 终端直连主机",
    icon: "terminal",
    aliases: ["ssh", "s", "sh", "bash", "term", "terminal", "shell", "zd", "zhongduan", "终端"]
  },
  {
    id: "docker",
    label: "Docker",
    badge: "@docker",
    desc: "Docker 容器与镜像",
    icon: "deployed_code",
    aliases: ["docker", "d", "dk", "doc", "dck", "container", "containers", "c", "rq", "rongqi", "容器"]
  },
  {
    id: "host",
    label: "主机",
    badge: "@host",
    desc: "主机节点监控与详情",
    icon: "dns",
    aliases: ["host", "hosts", "h", "server", "servers", "srv", "vps", "node", "zj", "zhuji", "jq", "jiqi", "主机", "机器"]
  },
  {
    id: "note",
    label: "备忘",
    badge: "@note",
    desc: "主机备忘录与凭证",
    icon: "description",
    aliases: ["note", "notes", "n", "nt", "memo", "bw", "beiwang", "备忘"]
  },
  {
    id: "action",
    label: "操作",
    badge: "@action",
    desc: "快捷命令与新建操作",
    icon: "bolt",
    aliases: ["action", "actions", "a", "act", "cmd", "op", "cz", "caozuo", "操作"]
  }
];

const MODULE_BY_ID = new Map(MODULES.map(m => [m.id, m]));

const COMBO_PRESETS = [
  {
    prefix: "@ssh",
    modules: ["ssh"],
    label: "SSH 直连",
    desc: "只搜 SSH 主机，回车直连 Bash（缩写 @s）",
    icon: "terminal"
  },
  {
    prefix: "@docker",
    modules: ["docker"],
    label: "Docker 容器",
    desc: "只搜 Docker 容器与宿主机容器（缩写 @d / @dk）",
    icon: "deployed_code"
  },
  {
    prefix: "@ssh-docker",
    modules: ["ssh", "docker"],
    label: "SSH + Docker",
    desc: "联查含 Docker 的 SSH 主机与容器（缩写 @s-d）",
    icon: "hub"
  },
  {
    prefix: "@host",
    modules: ["host"],
    label: "主机节点",
    desc: "只搜服务器监控详情（缩写 @h）",
    icon: "dns"
  },
  {
    prefix: "@note",
    modules: ["note"],
    label: "主机备忘",
    desc: "只搜备忘录、密码与运维记录（缩写 @n）",
    icon: "description"
  },
  {
    prefix: "@action",
    modules: ["action"],
    label: "快捷操作",
    desc: "只搜系统命令与新建入口（缩写 @a）",
    icon: "bolt"
  }
];

// 拼音缓存，避免高频输入时重复分词
const pinyinEntryCache = new Map();
const MAX_CACHE = 2000;

function normalizeFuzzySyllable(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/zh/g, "z")
    .replace(/ch/g, "c")
    .replace(/sh/g, "s")
    .replace(/ang/g, "an")
    .replace(/eng/g, "en")
    .replace(/ing/g, "in");
}

function getPinyinEntry(text) {
  const str = String(text || "");
  if (pinyinEntryCache.has(str)) return pinyinEntryCache.get(str);
  const chars = Array.from(str);
  // 使用 pinyin-pro 词典上下文注音，避免生僻古音多音字（如“港”被误读为 jiang）干扰检索
  const pyArr = pinyin(str, { toneType: "none", type: "array", nonZh: "spaced" });
  const tokens = chars.map((ch, idx) => {
    if (/[\u4e00-\u9fff]/.test(ch)) {
      const py = String(pyArr[idx] || pinyin(ch, { toneType: "none" }) || "").toLowerCase().replace(/[^a-z]/g, "");
      const fuzzy = normalizeFuzzySyllable(py);
      return {
        raw: ch,
        py,
        fuzzy,
        initial: py.slice(0, 1),
        fuzzyInitial: fuzzy.slice(0, 1),
        isZh: true
      };
    }
    const low = ch.toLowerCase();
    return {
      raw: ch,
      py: low,
      fuzzy: low,
      initial: low,
      fuzzyInitial: low,
      isZh: false
    };
  });
  const entry = {
    str,
    lower: str.toLowerCase(),
    tokens
  };
  if (pinyinEntryCache.size >= MAX_CACHE) {
    const firstKey = pinyinEntryCache.keys().next().value;
    pinyinEntryCache.delete(firstKey);
  }
  pinyinEntryCache.set(str, entry);
  return entry;
}

function matchPinyinTokens(entry, rawQuery, { fuzzy = false, continuous = false } = {}) {
  const q = (fuzzy ? normalizeFuzzySyllable(rawQuery) : String(rawQuery || "").toLowerCase()).replace(/\s+/g, "");
  if (!q) return null;
  const { tokens } = entry;
  const n = tokens.length;

  // 连续模式：从任意起点连续逐字匹配（支持每字匹配全拼、拼音前缀、或首字母）
  if (continuous) {
    for (let start = 0; start < n; start++) {
      const memo = new Map();
      const dfsCont = (ti, qi) => {
        if (qi === q.length) return [];
        if (ti >= n) return null;
        const key = (ti << 10) | qi;
        if (memo.has(key)) return memo.get(key);
        const tok = tokens[ti];
        const syllable = fuzzy ? tok.fuzzy : tok.py;
        if (syllable) {
          const maxLen = Math.min(syllable.length, q.length - qi);
          for (let len = maxLen; len >= 1; len--) {
            if (q.slice(qi, qi + len) === syllable.slice(0, len)) {
              const rest = dfsCont(ti + 1, qi + len);
              if (rest !== null) {
                const ans = [ti, ...rest];
                memo.set(key, ans);
                return ans;
              }
            }
          }
        }
        memo.set(key, null);
        return null;
      };
      const hit = dfsCont(start, 0);
      if (hit && hit.length && hit.some(idx => tokens[idx] && tokens[idx].isZh)) {
        return hit;
      }
    }
    return null;
  }

  // 非连续模式：允许跳字（如 mwg -> 美西瓦工GIA, jlns -> 家里nas）
  const memo = new Map();
  function dfs(ti, qi) {
    if (qi === q.length) return [];
    if (ti >= n) return null;
    const key = (ti << 10) | qi;
    if (memo.has(key)) return memo.get(key);

    const tok = tokens[ti];
    const syllable = fuzzy ? tok.fuzzy : tok.py;
    if (syllable) {
      const maxLen = Math.min(syllable.length, q.length - qi);
      for (let len = maxLen; len >= 1; len--) {
        if (q.slice(qi, qi + len) === syllable.slice(0, len)) {
          const rest = dfs(ti + 1, qi + len);
          if (rest !== null) {
            const ans = [ti, ...rest];
            memo.set(key, ans);
            return ans;
          }
        }
      }
    }
    const skip = dfs(ti + 1, qi);
    memo.set(key, skip);
    return skip;
  }

  const hit = dfs(0, 0);
  if (!hit || !hit.length) return null;
  if (!hit.some(idx => tokens[idx] && tokens[idx].isZh)) return null;
  return hit;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resolveSingleModuleSegment(seg) {
  const raw = String(seg || "").trim().toLowerCase();
  if (!raw) return null;

  // 1. 精确命中 ID 或别名
  for (const mod of MODULES) {
    if (mod.id === raw || mod.aliases.includes(raw)) return mod.id;
  }
  // 2. 前缀命中 ID 或别名（长度 >= 1）
  for (const mod of MODULES) {
    if (mod.id.startsWith(raw) || mod.aliases.some(a => a.startsWith(raw))) return mod.id;
  }
  // 3. 拼音命中中文标签
  for (const mod of MODULES) {
    if (pinyinMatch(mod.label, raw, { precision: "start", continuous: false, insensitive: true })) {
      return mod.id;
    }
  }
  // 4. fuzzysort 模糊命中模块 ID 或别名（fuzzysort v3 score ∈ (0, 1]）
  let bestId = null;
  let bestScore = 0;
  for (const mod of MODULES) {
    const candidates = [mod.id, ...mod.aliases];
    for (const c of candidates) {
      const r = fuzzysort.single(raw, c);
      if (r && r.score > bestScore) {
        bestScore = r.score;
        bestId = mod.id;
      }
    }
  }
  return bestScore > 0.35 ? bestId : null;
}

function parseAtToken(atToken) {
  const body = atToken.slice(1).trim();
  if (!body) return { raw: atToken, modules: [], segments: [], incomplete: true };
  const segments = body.split(/[-+,/]+/).filter(Boolean);
  const trailingSep = /[-+,/]$/.test(body);
  const modules = [];
  let unmatched = false;
  for (const seg of segments) {
    const resolved = resolveSingleModuleSegment(seg);
    if (resolved) {
      if (!modules.includes(resolved)) modules.push(resolved);
    } else {
      unmatched = true;
    }
  }
  return { raw: atToken, modules, segments, trailingSep, unmatched };
}

function buildPrefixSuggestions(rawInput) {
  const str = String(rawInput || "");
  // 检查当前光标/尾部是否正在输入 @前缀（即最后一个非空词以 @ 开头且没有尾随空格）
  const m = str.match(/(?:^|\s)(@[^\s]*)$/);
  if (!m) return [];
  const typing = m[1];
  const body = typing.slice(1).toLowerCase();

  if (!body) {
    return COMBO_PRESETS.map(p => ({ ...p, insertText: p.prefix + " " }));
  }

  // 如果包含连字符（如 @s- 或 @s-d），优先提供组合建议
  if (body.includes("-")) {
    const parts = body.split("-");
    const leftResolved = resolveSingleModuleSegment(parts[0]);
    const rightPart = parts[1] || "";
    const combos = [];
    if (leftResolved) {
      for (const mod of MODULES) {
        if (mod.id === leftResolved) continue;
        const hitRight = !rightPart || resolveSingleModuleSegment(rightPart) === mod.id || mod.id.startsWith(rightPart);
        if (hitRight) {
          const leftMod = MODULE_BY_ID.get(leftResolved);
          combos.push({
            prefix: `@${leftResolved}-${mod.id}`,
            modules: [leftResolved, mod.id],
            label: `${leftMod.label} + ${mod.label}`,
            desc: leftResolved === "ssh" && mod.id === "docker"
              ? "联查含 Docker 的 SSH 主机与容器（缩写 @s-d）"
              : `组合筛选 ${leftMod.label} 与 ${mod.label}`,
            icon: mod.icon,
            insertText: `@${leftResolved}-${mod.id} `
          });
        }
      }
    }
    return combos.slice(0, 6);
  }

  // 常规 @xxx 补全：用 fuzzysort + 前缀过滤 COMBO_PRESETS
  const scored = COMBO_PRESETS.map(preset => {
    const clean = preset.prefix.slice(1);
    let score = -Infinity;
    if (clean.startsWith(body)) score = 1000 - clean.length;
    else if (preset.modules.some(mid => resolveSingleModuleSegment(body) === mid)) score = 800;
    else {
      const r = fuzzysort.single(body, `${clean} ${preset.label} ${preset.desc}`);
      if (r) score = 500 + r.score;
      else if (pinyinMatch(preset.label, body, { precision: "start", continuous: false })) score = 600;
    }
    return { preset, score };
  })
    .filter(x => x.score > -Infinity)
    .sort((a, b) => b.score - a.score)
    .map(x => ({ ...x.preset, insertText: x.preset.prefix + " " }));

  return scored.slice(0, 6);
}

/**
 * 解析搜索词：
 * - 提取独立 `@` 模块前缀（支持 `@docker`, `@ssh`, `@s-d`, `@ssh-docker`, `@s @d` 等）
 * - 绝不把 `ssh root@198.51.100.10` 中的 `root@host` 误判为前缀
 */
function parseQuery(rawQuery) {
  const raw = String(rawQuery || "");
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      raw,
      text: "",
      terms: [],
      modules: [],
      prefixTokens: [],
      hasPrefix: false,
      isTypingPrefix: false,
      suggestions: []
    };
  }

  const parts = trimmed.split(/\s+/);
  const modules = [];
  const prefixTokens = [];
  const textParts = [];

  for (const part of parts) {
    if (part.startsWith("@")) {
      const parsed = parseAtToken(part);
      prefixTokens.push(parsed);
      for (const mid of parsed.modules) {
        if (!modules.includes(mid)) modules.push(mid);
      }
    } else {
      textParts.push(part);
    }
  }

  const text = textParts.join(" ").trim();
  const terms = text ? text.split(/\s+/).filter(Boolean) : [];
  const isTypingPrefix = /(?:^|\s)@[^\s]*$/.test(raw);
  const suggestions = isTypingPrefix ? buildPrefixSuggestions(raw) : [];

  return {
    raw,
    text,
    terms,
    modules,
    prefixTokens,
    hasPrefix: prefixTokens.length > 0,
    isTypingPrefix,
    suggestions
  };
}

/**
 * 单字段匹配：返回 { score, indexes } 或 null
 * 综合：直字精确命中 > pinyin-pro 连续拼音 > pinyin-pro 简拼/混合/非连续 > 中文模糊音 > fuzzysort 英文模糊
 */
function matchSingleTerm(text, term) {
  const src = String(text || "");
  const q = String(term || "").trim();
  if (!q) return { score: 1, indexes: [] };
  if (!src) return null;

  const lowerSrc = src.toLowerCase();
  const lowerQ = q.toLowerCase();

  // 1. 直接子串精确匹配（最高优先级）
  const directIdx = lowerSrc.indexOf(lowerQ);
  if (directIdx >= 0) {
    const indexes = [];
    for (let i = 0; i < lowerQ.length; i++) indexes.push(directIdx + i);
    const prefixBonus = directIdx === 0 ? 220 : 0;
    const exactBonus = lowerSrc === lowerQ ? 300 : 0;
    return { score: 1000 + prefixBonus + exactBonus - directIdx * 2, indexes };
  }

  // 2. pinyin-pro 上下文词典注音匹配（连续全拼/简拼/混合拼 > 非连续简拼 > 模糊音）
  // 仅当查询词包含英文字母且不含点号（排除纯数字/IP/精确域名）时才走拼音匹配，避免冷启动开销
  const hasZh = /[\u4e00-\u9fff]/.test(src);
  if (hasZh && /[a-z]/i.test(q) && !q.includes(".")) {
    const entry = getPinyinEntry(src);

    // 2a. 连续精确拼音（全拼 / 前缀 / 连续首字母 / 混合拼，如 jia -> 家, jialinas -> 家里nas, skxg -> 司空香港）
    const contHit = matchPinyinTokens(entry, q, { fuzzy: false, continuous: true });
    if (contHit && contHit.length) {
      const prefixBonus = contHit[0] === 0 ? 120 : 0;
      return { score: 860 + prefixBonus - contHit[0] * 3, indexes: contHit };
    }

    // 2b. 非连续精确拼音（如 mwg -> 美西瓦工GIA, jlns -> 家里nas）
    const skipHit = matchPinyinTokens(entry, q, { fuzzy: false, continuous: false });
    if (skipHit && skipHit.length) {
      const span = skipHit[skipHit.length - 1] - skipHit[0] + 1;
      const compactBonus = Math.max(0, 80 - (span - skipHit.length) * 12);
      return { score: 720 + compactBonus - skipHit[0] * 2, indexes: skipHit };
    }

    // 2c. 中文模糊音（平翘舌 z/zh, c/ch, s/sh；前后鼻音 an/ang, en/eng, in/ing，如 zendaoxg -> 振刀香港）
    const fuzzyContHit = matchPinyinTokens(entry, q, { fuzzy: true, continuous: true });
    if (fuzzyContHit && fuzzyContHit.length) {
      const prefixBonus = fuzzyContHit[0] === 0 ? 80 : 0;
      return { score: 660 + prefixBonus - fuzzyContHit[0] * 2, indexes: fuzzyContHit };
    }
    const fuzzySkipHit = matchPinyinTokens(entry, q, { fuzzy: true, continuous: false });
    if (fuzzySkipHit && fuzzySkipHit.length) {
      const span = fuzzySkipHit[fuzzySkipHit.length - 1] - fuzzySkipHit[0] + 1;
      const compactBonus = Math.max(0, 60 - (span - fuzzySkipHit.length) * 10);
      return { score: 600 + compactBonus - fuzzySkipHit[0] * 2, indexes: fuzzySkipHit };
    }
  }

  // 5. fuzzysort 英文 / IP / 容器名 / 混合缩写模糊匹配（要求一定紧凑度，避免单字母过松噪音；
  // 含点号的精确域名/IP 如 node-7.e2e.example.invalid 或 10.0.0.2 仅走上方直字匹配，防止误命中 node-17 / 10.0.0.12）
  if (q.includes(".")) return null;
  const fz = fuzzysort.single(q, src);
  if (fz && fz.score > 0.28) {
    const indexes = Array.isArray(fz.indexes) ? fz.indexes : [];
    const indexSet = new Set(indexes);
    const splitsNumber = indexes.some(
      idx => idx > 0 && /\d/.test(src[idx]) && /\d/.test(src[idx - 1]) && !indexSet.has(idx - 1)
    );
    if (!splitsNumber) {
      // fuzzysort v3 score in (0, 1]
      const mapped = Math.round(320 + fz.score * 360);
      return { score: mapped, indexes };
    }
  }

  return null;
}

/**
 * 多字段 + 多词联合匹配：
 * fields 可以是 string[]，也可以是 { text, weight }[]
 * 返回 { score, matchedTerms } 或 null
 */
function matchFields(rawQuery, fields) {
  const parsed = typeof rawQuery === "string" ? parseQuery(rawQuery) : rawQuery;
  if (!parsed || !parsed.terms.length) return { score: 1, parsed };

  const normalizedFields = (fields || [])
    .map((f, idx) => {
      if (f && typeof f === "object") {
        return { text: String(f.text || ""), weight: Number(f.weight || 1) };
      }
      return { text: String(f || ""), weight: idx === 0 ? 1.25 : 1 };
    })
    .filter(f => f.text);

  if (!normalizedFields.length) return null;

  let totalScore = 0;
  for (const term of parsed.terms) {
    let bestTermScore = -Infinity;
    for (const f of normalizedFields) {
      const hit = matchSingleTerm(f.text, term);
      if (hit) {
        const weighted = hit.score * f.weight;
        if (weighted > bestTermScore) bestTermScore = weighted;
      }
    }
    if (bestTermScore === -Infinity) return null;
    totalScore += bestTermScore;
  }

  return { score: Math.round(totalScore / parsed.terms.length), parsed };
}

/**
 * 布尔快捷方法：判断是否匹配任意字段（自动忽略 @ 前缀）
 */
function matches(rawQuery, ...fields) {
  return Boolean(matchFields(rawQuery, fields));
}

/**
 * 高亮渲染：支持中文/全拼/简拼/模糊音/英文模糊匹配区间精确包裹 <mark>
 */
function highlightHtml(text, rawQuery) {
  const src = String(text || "");
  if (!src) return "";
  const parsed = typeof rawQuery === "string" ? parseQuery(rawQuery) : rawQuery;
  if (!parsed || !parsed.terms.length) return escapeHtml(src);

  const hitSet = new Set();
  for (const term of parsed.terms) {
    const res = matchSingleTerm(src, term);
    if (res && res.indexes && res.indexes.length) {
      for (const idx of res.indexes) hitSet.add(idx);
    }
  }
  if (!hitSet.size) return escapeHtml(src);

  const chars = Array.from(src);
  let out = "";
  let inMark = false;
  for (let i = 0; i < chars.length; i++) {
    const shouldMark = hitSet.has(i);
    if (shouldMark && !inMark) {
      out += "<mark>";
      inMark = true;
    } else if (!shouldMark && inMark) {
      out += "</mark>";
      inMark = false;
    }
    out += escapeHtml(chars[i]);
  }
  if (inMark) out += "</mark>";
  return out;
}

/**
 * 应用建议补全到当前输入值（替换末尾正在输入的 @xxx）
 */
function applyPrefixSuggestion(rawInput, insertText) {
  const str = String(rawInput || "");
  if (/(?:^|\s)@[^\s]*$/.test(str)) {
    return str.replace(/(^|\s)@[^\s]*$/, `$1${insertText}`);
  }
  const trimmed = str.trimStart();
  return `${insertText}${trimmed}`;
}

const SP_SEARCH = {
  MODULES,
  MODULE_BY_ID,
  COMBO_PRESETS,
  parseQuery,
  matchSingleTerm,
  matchFields,
  matches,
  highlightHtml,
  applyPrefixSuggestion
};

if (typeof window !== "undefined") {
  window.SP_SEARCH = SP_SEARCH;
}

export default SP_SEARCH;
export {
  MODULES,
  MODULE_BY_ID,
  COMBO_PRESETS,
  parseQuery,
  matchSingleTerm,
  matchFields,
  matches,
  highlightHtml,
  applyPrefixSuggestion
};
