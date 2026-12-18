import * as ScramjetController from "@mercuryworkshop/scramjet-controller";

const { ManagedPlugin } = ScramjetController;

function parseRawRuleset(content) {
  const rules = [];
  for (let line of content.split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith("#") || line.startsWith("!")) continue;

    if (line.startsWith("127.0.0.1") || line.startsWith("0.0.0.0")) {
      const host = line.split(/\s+/)[1];
      if (host && host !== "localhost") rules.push(host);
    } else if (line.startsWith("||")) {
      const domain = line.slice(2).replace(/\^.*$/, "");
      if (domain) rules.push(domain);
    } else {
      rules.push(line);
    }
  }
  return rules;
}

export class AdblockRuleset {
  domains = new Set();
  patterns = [];

  static fromRaw(content) {
    const ruleset = new AdblockRuleset();
    ruleset.addRaw(content);
    return ruleset;
  }

  add(rules) {
    for (const rawRule of rules) {
      const rule = rawRule.trim().toLowerCase();
      if (!rule || rule.startsWith("#") || rule.startsWith("!")) continue;

      if (rule.length > 2 && rule.startsWith("/") && rule.endsWith("/")) {
        try {
          this.patterns.push({
            raw: rule,
            regex: new RegExp(rule.slice(1, -1), "i"),
          });
        } catch (err) {
          console.warn(`[chemical] invalid adblock regex "${rule}"`, err);
        }
      } else if (rule.includes("*") || rule.includes("?")) {
        const source = rule
          .replace(/[.+^${}()|[\]\\]/g, "\\$&")
          .replace(/\*/g, ".*")
          .replace(/\?/g, ".");
        this.patterns.push({ raw: rule, regex: new RegExp(`^${source}$`, "i") });
      } else {
        this.domains.add(rule);
      }
    }
  }

  addRaw(content) {
    this.add(parseRawRuleset(content));
  }

  remove(rule) {
    const clean = rule.trim().toLowerCase();
    this.domains.delete(clean);
    this.patterns = this.patterns.filter((p) => p.raw !== clean);
  }

  clear() {
    this.domains.clear();
    this.patterns = [];
  }

  match(url) {
    const hostname = url.hostname.toLowerCase();
    if (this.domains.has(hostname)) return hostname;

    const labels = hostname.split(".");
    for (let i = 1; i < labels.length - 1; i++) {
      const parent = labels.slice(i).join(".");
      if (this.domains.has(parent)) return parent;
    }

    const href = url.href.toLowerCase();
    for (const { raw, regex } of this.patterns) {
      if (regex.test(hostname) || regex.test(href)) return raw;
    }
    return null;
  }
}

let defaultRuleset = null;

export function loadDefaultRuleset() {
  defaultRuleset ??= import("./blacklist.txt?raw").then(({ default: text }) =>
    AdblockRuleset.fromRaw(text),
  );
  return defaultRuleset;
}

export class AdblockPlugin extends ManagedPlugin {
  constructor(options = {}) {
    super("scramjet-adblock", []);
    this.enabled = options.enabled ?? true;
    this.blockedStatus = options.blockedStatus ?? 204;
    this.onBlock = options.onBlock;
    this.blockedCount = 0;
    this.ruleset = new AdblockRuleset();
    this.rulesets = [this.ruleset];

    if (options.rules) this.ruleset.add(options.rules);
    for (const raw of options.rawRulesets ?? []) this.ruleset.addRaw(raw);

    this.ready = options.defaultRules
      ? loadDefaultRuleset().then((ruleset) => {
          this.rulesets.push(ruleset);
        })
      : Promise.resolve();
  }

  get blockedDomains() {
    return this.ruleset.domains;
  }

  get patternRules() {
    return this.ruleset.patterns;
  }

  resetCount() {
    this.blockedCount = 0;
  }

  addRules(rules) {
    this.ruleset.add(rules);
  }

  parseAndAddRawRuleset(content) {
    this.ruleset.addRaw(content);
  }

  removeRule(rule) {
    this.ruleset.remove(rule);
  }

  clearRules() {
    this.ruleset.clear();
  }

  isBlocked(rawUrl) {
    let url;
    try {
      url = new URL(rawUrl);
    } catch {
      return { blocked: false };
    }
    for (const ruleset of this.rulesets) {
      const matchedRule = ruleset.match(url);
      if (matchedRule) return { blocked: true, matchedRule };
    }
    return { blocked: false };
  }

  install(frame) {
    super.install(frame);

    this.tap(frame.fetchHandler.hooks.fetch.request, async (ctx, props) => {
      if (!this.enabled || props.earlyResponse) return;
      await this.ready;

      const url = ctx.parsed.url.href;
      const { blocked, matchedRule } = this.isBlocked(url);
      if (!blocked) return;

      this.blockedCount++;
      this.onBlock?.(url, matchedRule);
      // Scramjet converts a native Response passed as earlyResponse itself.
      props.earlyResponse = new Response(null, {
        status: this.blockedStatus,
        statusText: "Blocked by Scramjet Adblock",
        headers: { "x-scramjet-blocked-by": "adblock-plugin" },
      });
    });
  }
}
