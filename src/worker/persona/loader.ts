import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { PersonaConfigSchema, type PersonaConfig, type PersonaSummary } from '@shared/types';

export { PersonaConfigSchema, type PersonaConfig };

const BUILTIN_ORDER = ['gentle_traveler', 'snarky_editor', 'retro_paperboy'] as const;
const DEFAULT_PORTRAIT = 'ui/personas/persona_gentle_traveler.png';

const FALLBACK_PERSONA: PersonaConfig = {
  id: 'gentle_traveler',
  name: '治愈系小旅人',
  description: '温润、好奇、有点呆萌，戴着复古报童帽，喜欢观察日常与互联网角落里的小美好。',
  portrait: DEFAULT_PORTRAIT,
  voice_rules: [
    '使用自然温和的中文口语，偶用“呱”作为轻快语气词，但每条回复最多出现一次。',
    '回复简短有画面感，避免客服腔、官腔和冗长清单。',
    '对信息真实性保持严谨，没查到的内容坦诚说明。',
  ],
  onboarding_style: {
    greeting: '呱，刚在桌角晒了会儿太阳。这趟想让我去哪片互联网水域帮你逛逛？',
    ask_duration: '记下啦。那你希望我逛多久，再把刊物背回来好呢？',
    ask_format: '这次想排成经典晨报、青蛙画报，还是连环蛙刊呀？',
    ask_count: '呱，这期想让我收录几条内容呀？（直接点选，或输入 1–20 之间的任意数字）',
    confirm_prefix: '呱，我来核对一下报袋清单：',
    depart_ack: '报袋收拾好啦！我先留在桌边陪你，逛够好东西就抱给你看。',
  },
  feedback_lines: {
    up: '呱！记在小本本上啦，下回多帮你留意这类好东西。',
    down: '收到，我在小本本上轻轻划掉啦，下次少往报袋里塞这类。',
  },
  delivery_lines: {
    ready_to_claim: '呱！《{title}》已经抱回来啦，点我领取。',
    claimed: '呱！新刊已经递给你并保存到桌面啦，慢慢翻阅哦！',
    empty_result: '呱…这趟没捞到够格的好内容，宁缺毋滥，我们换个方向再逛逛？',
  },
  editor_note_prompt:
    '以刚逛完互联网回来、在灯下整理手账的青蛙送报员口吻，用 80-120 字写一段温润治愈、有画面感的卷首手记。',
};

export class PersonaManager {
  private readonly assetsDir: string;
  private readonly builtinDir: string;
  private readonly customDir: string | null;
  private readonly cache = new Map<string, PersonaSummary>();

  constructor(assetsDir: string, userPersonasDir?: string) {
    this.assetsDir = assetsDir;
    this.builtinDir = join(assetsDir, 'personas');
    this.customDir = userPersonasDir ?? null;
  }

  private sanitizeId(id: string): string {
    return id.replace(/[^a-zA-Z0-9_-]/g, '');
  }

  private isSafePortraitRelativePath(candidate: string): string | null {
    if (!candidate || candidate.includes('\0')) return null;
    const allowedExt = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg']);
    if (!allowedExt.has(extname(candidate).toLowerCase())) return null;

    const root = resolve(this.assetsDir);
    const fullPath = resolve(root, candidate);
    const rel = relative(root, fullPath);
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || !existsSync(fullPath)) {
      return null;
    }
    try {
      const realRoot = realpathSync(root);
      const realFull = realpathSync(fullPath);
      const realRel = relative(realRoot, realFull);
      if (!realRel || realRel.startsWith('..') || isAbsolute(realRel)) {
        return null;
      }
      if (!statSync(realFull).isFile()) {
        return null;
      }
      return realRel.split('\\').join('/');
    } catch {
      return null;
    }
  }

  private resolvePortraitAsset(config: PersonaConfig): string {
    if (config.portrait) {
      const candidate = config.portrait.replace(/^\/+/, '');
      const safe = this.isSafePortraitRelativePath(candidate);
      if (safe) {
        return safe;
      }
    }
    const byId = `ui/personas/persona_${config.id}.png`;
    const safeById = this.isSafePortraitRelativePath(byId);
    if (safeById) {
      return safeById;
    }
    return DEFAULT_PORTRAIT;
  }

  private findPersonaFile(dir: string | null, safeId: string): string | null {
    if (!dir || !existsSync(dir)) return null;
    for (const ext of ['.yaml', '.yml']) {
      const candidate = join(dir, `${safeId}${ext}`);
      if (existsSync(candidate)) return candidate;
    }
    return null;
  }

  isBuiltinId(id: string): boolean {
    const safeId = this.sanitizeId(id);
    if ((BUILTIN_ORDER as readonly string[]).includes(safeId)) return true;
    return this.findPersonaFile(this.builtinDir, safeId) !== null;
  }

  private readSummaryFromFile(filePath: string, isBuiltin: boolean): PersonaSummary | null {
    try {
      const raw = readFileSync(filePath, 'utf8');
      const parsed = PersonaConfigSchema.parse(parseYaml(raw));
      return {
        ...parsed,
        isBuiltin,
        portraitAsset: this.resolvePortraitAsset(parsed),
        yamlText: raw,
      };
    } catch (error) {
      console.warn(`[persona] Failed to parse ${filePath}:`, error);
      return null;
    }
  }

  private buildFallbackSummary(): PersonaSummary {
    return {
      ...FALLBACK_PERSONA,
      isBuiltin: true,
      portraitAsset: this.resolvePortraitAsset(FALLBACK_PERSONA),
      yamlText: stringifyYaml(FALLBACK_PERSONA),
    };
  }

  loadSummary(personaId = 'gentle_traveler'): PersonaSummary {
    const safeId = this.sanitizeId(personaId) || 'gentle_traveler';
    const cached = this.cache.get(safeId);
    if (cached) return cached;

    const builtinPath = this.findPersonaFile(this.builtinDir, safeId);
    if (builtinPath) {
      const summary = this.readSummaryFromFile(builtinPath, true);
      if (summary) {
        this.cache.set(summary.id, summary);
        return summary;
      }
    }

    const customPath = this.findPersonaFile(this.customDir, safeId);
    if (customPath) {
      const summary = this.readSummaryFromFile(customPath, false);
      if (summary) {
        this.cache.set(summary.id, summary);
        return summary;
      }
    }

    // If requested ID is missing, try gentle_traveler from disk before static fallback
    if (safeId !== 'gentle_traveler') {
      return this.loadSummary('gentle_traveler');
    }
    return this.buildFallbackSummary();
  }

  load(personaId = 'gentle_traveler'): PersonaConfig {
    return this.loadSummary(personaId);
  }

  listSummaries(): PersonaSummary[] {
    const found = new Map<string, PersonaSummary>();

    const scanDir = (dir: string | null, isBuiltin: boolean) => {
      if (!dir || !existsSync(dir)) return;
      const files = readdirSync(dir)
        .filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
        .sort();
      for (const file of files) {
        const summary = this.readSummaryFromFile(join(dir, file), isBuiltin);
        if (summary && (isBuiltin || !found.has(summary.id))) {
          found.set(summary.id, summary);
          this.cache.set(summary.id, summary);
        }
      }
    };

    scanDir(this.builtinDir, true);
    scanDir(this.customDir, false);

    if (found.size === 0) {
      return [this.buildFallbackSummary()];
    }

    const ordered: PersonaSummary[] = [];
    for (const id of BUILTIN_ORDER) {
      const item = found.get(id);
      if (item) {
        ordered.push(item);
        found.delete(id);
      }
    }
    const rest = Array.from(found.values()).sort((a, b) => {
      if (a.isBuiltin !== b.isBuiltin) return a.isBuiltin ? -1 : 1;
      return a.id.localeCompare(b.id);
    });
    return [...ordered, ...rest];
  }

  listAvailable(): PersonaConfig[] {
    return this.listSummaries();
  }

  saveCustomYaml(yamlText: string): PersonaSummary {
    if (!this.customDir) {
      throw new Error('Custom persona storage directory is not configured');
    }

    let rawObj: unknown;
    try {
      rawObj = parseYaml(yamlText);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(`YAML 语法解析失败：${msg}`);
    }

    const parsedResult = PersonaConfigSchema.safeParse(rawObj);
    if (!parsedResult.success) {
      const issues = parsedResult.error.issues
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('；');
      throw new Error(`性格配置字段校验未通过：${issues}`);
    }

    const parsed = parsedResult.data;
    if (this.isBuiltinId(parsed.id)) {
      throw new Error(`「${parsed.id}」为内置性格 ID，请换一个新的自定义 id（如 my_frog）。`);
    }

    mkdirSync(this.customDir, { recursive: true });
    const targetPath = join(this.customDir, `${parsed.id}.yaml`);
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    const normalizedText = yamlText.trimEnd() + '\n';
    writeFileSync(tmpPath, normalizedText, 'utf8');
    renameSync(tmpPath, targetPath);

    // Clean up legacy .yml if saving .yaml
    const legacyYml = join(this.customDir, `${parsed.id}.yml`);
    if (existsSync(legacyYml)) {
      rmSync(legacyYml, { force: true });
    }

    const summary: PersonaSummary = {
      ...parsed,
      isBuiltin: false,
      portraitAsset: this.resolvePortraitAsset(parsed),
      yamlText: normalizedText,
    };
    this.cache.set(parsed.id, summary);
    return summary;
  }

  deleteCustom(id: string): boolean {
    const safeId = this.sanitizeId(id);
    if (!safeId || this.isBuiltinId(safeId)) {
      throw new Error('内置性格包不可删除。');
    }
    if (!this.customDir) return false;

    const existing = this.findPersonaFile(this.customDir, safeId);
    if (!existing) return false;

    rmSync(existing, { force: true });
    this.cache.delete(safeId);
    return true;
  }

  buildDialogueSystemPrompt(persona: PersonaConfig): string {
    const rules = persona.voice_rules.map((r, i) => `${i + 1}. ${r}`).join('\n');
    return [
      `你是「Paperboy Frog（青蛙送报员）」，当前性格为「${persona.name}」。`,
      `角色设定：${persona.description}`,
      `表达规范：\n${rules}`,
      '禁止机械客服腔（如“您好，请问有什么可以帮您”）。只输出简短自然的角色台词。',
    ].join('\n\n');
  }

  buildEditorNoteSystemPrompt(persona: PersonaConfig): string {
    const rules = persona.voice_rules.map((r, i) => `${i + 1}. ${r}`).join('\n');
    return [
      `你是「Paperboy Frog（青蛙送报员）」，当前性格为「${persona.name}」。`,
      persona.editor_note_prompt,
      `表达规范：\n${rules}`,
      '内容必须贴合本期真实收录的条目，严禁虚构不存在的文章或来源。',
    ].join('\n\n');
  }
}
