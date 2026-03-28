import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { chromium } from 'playwright';

// ─── Configuration ──────────────────────────────────────────────────────────────
const MAX_ITERATIONS = 20;
const RATE_LIMIT_MS = 4000;
const CONTENT_MAX_CHARS = 15000;
const SCROLL_CYCLES = 2;
const SCROLL_WAIT_MS = 1500;
const FETCH_TIMEOUT_MS = 15000;
const PAGE_TIMEOUT_MS = 20000;

const CSV_HEADERS = 'ID,Title,Company,URL,Platform,Requirements,Salary,Match';

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0',
];

// ─── Resolve CSV path once at startup ───────────────────────────────────────────
function resolveCSVPath() {
  const now = new Date();
  // UTC-3
  const utc3 = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const y = utc3.getUTCFullYear();
  const mo = String(utc3.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc3.getUTCDate()).padStart(2, '0');
  const h = String(utc3.getUTCHours()).padStart(2, '0');
  const mi = String(utc3.getUTCMinutes()).padStart(2, '0');
  const filename = `${y}_${mo}_${d}T${h}${mi}-openings.csv`;

  const exportDir = path.resolve(process.cwd(), 'exports', 'hunts');
  if (!fs.existsSync(exportDir)) {
    fs.mkdirSync(exportDir, { recursive: true });
  }

  const filePath = path.resolve(exportDir, filename);

  // Create file with headers if it doesn't exist
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, CSV_HEADERS + '\n', 'utf-8');
    console.log(`  [CSV] Created: ${filePath}`);
  }

  return filePath;
}

// ─── Tool Definitions (Gemini Function Declarations) ────────────────────────────
const toolDeclarations = [
  {
    name: 'scrape_job_platform',
    description:
      'Launches a headless Chromium browser to scrape a job listing page. Returns cleaned text. ' +
      'Use for LinkedIn, Indeed, Glassdoor, or any JS-heavy page.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: {
          type: 'STRING',
          description: 'The full URL to scrape.',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'fetch_url',
    description:
      'Simple HTTP GET request. Returns text content. ' +
      'Best for GitHub Issues and API-friendly sources. Does NOT run JavaScript.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: { type: 'STRING', description: 'The URL to fetch.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'append_csv_rows',
    description:
      'Appends one or more job rows to the CSV export file IMMEDIATELY. ' +
      'Call this AS SOON AS you have analyzed results from a platform — do NOT wait until the end. ' +
      'Each row is a CSV line (no header). Columns: ID,Title,Company,URL,Platform,Requirements,Salary,Match. ' +
      'Use double-quotes around fields containing commas.',
    parameters: {
      type: 'OBJECT',
      properties: {
        rows: {
          type: 'STRING',
          description:
            'One or more CSV rows to append (newline-separated). Do NOT include the header row. ' +
            'Example: "123,\"Dev React\",\"ACME Inc\",\"https://example.com/job/123\",Indeed,\"React, Node.js\",\"Não informado\",8"',
        },
      },
      required: ['rows'],
    },
  },
];

// ─── Tool Implementations ───────────────────────────────────────────────────────

/** Scrapes a URL with headless Chromium + multi-scroll */
async function executeScrapeJobPlatform({ url }) {
  console.log(`  [Scraper] Navigating to: ${url}`);
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const userAgent = USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
    const context = await browser.newContext({
      userAgent,
      viewport: { width: 1920, height: 1080 },
      locale: 'pt-BR',
    });
    const page = await context.newPage();

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: PAGE_TIMEOUT_MS });

    // Multi-scroll to trigger infinite-scroll loading
    for (let i = 1; i <= SCROLL_CYCLES; i++) {
      console.log(`  [Scraper] Scroll ${i}/${SCROLL_CYCLES}...`);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(SCROLL_WAIT_MS);
    }

    // Extract cleaned text
    const content = await page.evaluate(() => {
      document.querySelectorAll('script, style, nav, footer, iframe, img, svg, header, aside, [role="banner"], [role="navigation"]').forEach(el => el.remove());
      return document.body.innerText;
    });

    const truncated = content.substring(0, CONTENT_MAX_CHARS);
    console.log(`  [Scraper] Extracted ${content.length} chars (sent ${truncated.length}).`);
    return { result: truncated };
  } catch (err) {
    console.error(`  [Scraper] Error: ${err.message}`);
    return { error: `Failed to scrape "${url}": ${err.message}. Try a different URL or platform.` };
  } finally {
    if (browser) await browser.close();
  }
}

/** Simple HTTP fetch */
async function executeFetchUrl({ url }) {
  console.log(`  [Fetch] GET ${url}`);
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENTS[0], Accept: 'text/html,application/xhtml+xml,application/json' },
    });
    clearTimeout(timeout);

    if (!res.ok) return { error: `HTTP ${res.status} ${res.statusText} for ${url}` };

    const text = await res.text();
    console.log(`  [Fetch] Received ${text.length} chars.`);
    return { result: text.substring(0, CONTENT_MAX_CHARS) };
  } catch (err) {
    console.error(`  [Fetch] Error: ${err.message}`);
    return { error: `Failed to fetch "${url}": ${err.message}` };
  }
}

/** Appends rows to CSV file (incremental — data is saved immediately) */
let csvFilePath = null; // set at startup

function executeAppendCsvRows({ rows }) {
  if (!rows || rows.trim().length === 0) {
    return { error: 'No rows provided.' };
  }

  // Normalize: ensure trailing newline
  const normalized = rows.trim() + '\n';
  const lineCount = normalized.split('\n').filter(l => l.trim()).length;

  fs.appendFileSync(csvFilePath, normalized, 'utf-8');
  console.log(`  [CSV] Appended ${lineCount} row(s) to: ${csvFilePath}`);

  // Count total rows in file (minus header)
  const totalLines = fs.readFileSync(csvFilePath, 'utf-8').split('\n').filter(l => l.trim()).length - 1;
  return { result: `${lineCount} row(s) appended. Total jobs saved: ${totalLines}. File: ${csvFilePath}` };
}

// ─── Tool Dispatcher ────────────────────────────────────────────────────────────
const TOOL_HANDLERS = {
  scrape_job_platform: executeScrapeJobPlatform,
  fetch_url: executeFetchUrl,
  append_csv_rows: executeAppendCsvRows,
};

async function dispatchToolCall(call) {
  const handler = TOOL_HANDLERS[call.name];
  if (!handler) return { error: `Unknown tool: "${call.name}".` };
  try {
    return await handler(call.args);
  } catch (err) {
    console.error(`  [Tool Error] ${call.name}: ${err.message}`);
    return { error: `Tool "${call.name}" crashed: ${err.message}` };
  }
}

// ─── Main ReAct Loop ────────────────────────────────────────────────────────────
async function main() {
  const modelName = process.env.AI_MODEL || 'gemini-2.5-flash';
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error('❌ GEMINI_API_KEY not set. Export it or add to .env');
    process.exit(1);
  }

  // ── Load prompts ──────────────────────────────────────────────────────────
  const systemPromptPath = path.resolve(process.cwd(), 'system-prompt.md');
  const userPromptPath = path.resolve(process.cwd(), 'user-prompt.md');

  if (!fs.existsSync(systemPromptPath)) { console.error('❌ system-prompt.md not found.'); process.exit(1); }
  if (!fs.existsSync(userPromptPath)) { console.error('❌ user-prompt.md not found.'); process.exit(1); }

  const systemInstruction = fs.readFileSync(systemPromptPath, 'utf-8');
  const userPrompt = fs.readFileSync(userPromptPath, 'utf-8');

  // ── Create CSV file immediately ───────────────────────────────────────────
  csvFilePath = resolveCSVPath();

  console.log('╔══════════════════════════════════════════════════════════╗');
  console.log('║           🎯 Job Hunter AI — Starting Hunt             ║');
  console.log(`║  Model: ${modelName.padEnd(46)}  ║`);
  console.log(`║  Max Iterations: ${String(MAX_ITERATIONS).padEnd(37)}  ║`);
  console.log(`║  CSV: ${path.basename(csvFilePath).padEnd(49)}  ║`);
  console.log('╚══════════════════════════════════════════════════════════╝');

  // ── Initialize Gemini Chat ────────────────────────────────────────────────
  const ai = new GoogleGenAI({ apiKey });
  const tools = [{ functionDeclarations: toolDeclarations }];

  const chat = ai.chats.create({
    model: modelName,
    config: {
      systemInstruction,
      tools,
      temperature: 0.2,
    },
  });

  // ── ReAct Loop ────────────────────────────────────────────────────────────
  let iteration = 0;
  let nextMessage = userPrompt;

  while (iteration < MAX_ITERATIONS) {
    iteration++;
    console.log(`\n━━━ Turn ${iteration}/${MAX_ITERATIONS} ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);

    try {
      console.log('  Waiting for Gemini response...');
      const response = await chat.sendMessage({ message: nextMessage });

      if (response.functionCalls && response.functionCalls.length > 0) {
        console.log(`  📦 ${response.functionCalls.length} tool call(s):`);

        const functionResponses = [];
        for (const call of response.functionCalls) {
          console.log(`\n  🔧 ${call.name}(${JSON.stringify(call.args).substring(0, 150)})`);

          const result = await dispatchToolCall(call);

          if (result.error) {
            console.log(`  ⚠️  Error: ${result.error.substring(0, 150)}`);
          } else {
            console.log(`  ✅ OK`);
          }

          functionResponses.push({
            functionResponse: { name: call.name, response: result },
          });
        }

        nextMessage = functionResponses;

        console.log(`\n  ⏳ Cooldown ${RATE_LIMIT_MS}ms...`);
        await new Promise(r => setTimeout(r, RATE_LIMIT_MS));
      } else {
        // Final answer — no more tool calls
        console.log('\n╔══════════════════════════════════════════════════════════╗');
        console.log('║              ✅ Hunt Complete — Final Output             ║');
        console.log('╚══════════════════════════════════════════════════════════╝');
        console.log(response.text);

        // Show final CSV row count
        if (fs.existsSync(csvFilePath)) {
          const total = fs.readFileSync(csvFilePath, 'utf-8').split('\n').filter(l => l.trim()).length - 1;
          console.log(`\n📊 Total jobs saved: ${total} → ${csvFilePath}`);
        }
        break;
      }
    } catch (err) {
      if (err.message?.includes('API key not valid')) {
        console.error('\n❌ Fatal: Invalid GEMINI_API_KEY.');
        process.exit(1);
      }
      console.error(`\n⚠️  API error on turn ${iteration}: ${err.message}`);
      if (iteration >= MAX_ITERATIONS) break;
      console.log('  ⏳ Retrying in 10s...');
      await new Promise(r => setTimeout(r, 10000));
    }
  }

  if (iteration >= MAX_ITERATIONS) {
    console.log(`\n⚠️  Max iterations (${MAX_ITERATIONS}) reached.`);
    if (fs.existsSync(csvFilePath)) {
      const total = fs.readFileSync(csvFilePath, 'utf-8').split('\n').filter(l => l.trim()).length - 1;
      console.log(`📊 Jobs saved so far: ${total} → ${csvFilePath}`);
    }
  }

  console.log('\n🏁 Job Hunter AI finished.');
}

main().catch(err => { console.error('❌ Unhandled:', err); process.exit(1); });
