/**
 * 从实验室仓库源码统计「实验室规模」三个数字，并从小程序题库 CSV 统计对外
 * 题库数（questionBank），合并回写 src/data/labStats.json。
 *
 * 背景：官网 index.html / data.ts / Contact.tsx 曾各自写死 236 / 234 / 97，
 * 且都不等于真实值。此脚本让数字从源头算出，杜绝漂移：
 *   · experiments / examRefs / cheatsheets ← 实验室 content 源码
 *   · questionBank ← 小程序 questions/全部题目汇总.csv enabled=true 行数
 *
 * 用法（在本机、仓库都在时执行）：
 *   node scripts/sync-lab-stats.mjs [实验室仓库路径] [题库CSV路径]
 * 可选覆盖实验室仓库路径：
 *   node scripts/sync-lab-stats.mjs "D:/wbspace/网站--新字节航空/low-altitude-lab"
 *
 * 统计口径（与站点展示口径一致）：
 *   experiments  = src/experiments/index.ts 里 REGISTRY 的条目数（交互实验）
 *   examRefs     = src/content 下 code: '<数字>' 的唯一题号数（考点题号，去重）
 *   cheatsheets  = src/content/guides.ts 里 GuideTable/GuideItem 导出数（规章速查卡）
 *   questionBank = 题库主表 enabled=true 行数（对外「N 道真题」，2026-12-08 口径 1926）
 *
 * 注意：Cloudflare Pages 构建环境读不到实验室仓库与小程序 CSV，故本脚本是
 * 「维护时手动运行」，结果固化进 labStats.json 提交。官网构建只依赖该 JSON。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_LAB = 'D:/wbspace/网站--新字节航空/low-altitude-lab'
const labRoot = process.argv[2] || DEFAULT_LAB
const read = (rel) => readFileSync(path.join(labRoot, rel), 'utf8')

import { readdirSync, statSync } from 'node:fs'
function collectTs(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) collectTs(p, out)
    else if (p.endsWith('.ts')) out.push(p)
  }
  return out
}

// 1) 交互实验数：REGISTRY 里形如 'xxx': Xxx as (props...) 的条目
const registry = read('src/experiments/index.ts')
const experiments = (registry.match(/'[a-z0-9-]+':\s*\w+\s+as\s+\(props/g) || []).length

// 2) 唯一考点题号：src/content 下所有 code: '<数字>' 去重
const codes = new Set()
for (const file of collectTs(path.join(labRoot, 'src/content'))) {
  const src = readFileSync(file, 'utf8')
  for (const m of src.matchAll(/code:\s*'(\d+)'/g)) codes.add(m[1])
}
const examRefs = codes.size

// 3) 规章速查卡：guides.ts 顶层 export const xxx: GuideTable / GuideItem
const guides = read('src/content/guides.ts')
const cheatsheets = (guides.match(/^export const \w+: Guide(Table|Item)\s*=/gm) || []).length

// 4) 对外题库数（questionBank）：小程序题库主表 enabled=true 的行数。
//    口径 = 对外「题库 N 道真题」（2026-12-08 权威口径 1926）；
//    备考 1380 / 停用 195 等内部口径不参与。题干/解析含逗号与换行，
//    必须用引号感知的解析，不能按行 split。
const DEFAULT_BANK = 'C:/Users/Jiuze/WorkBuddy/小程序--新字节航空/questions/全部题目汇总.csv'
const bankCsvPath = process.argv[3] || DEFAULT_BANK

/** 全文件引号感知切分 CSV 记录（支持字段内逗号、换行、双引号转义） */
function splitCsvRecords(text) {
  const records = []
  let field = ''
  let record = []
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ }
        else inQuotes = false
      } else field += c
    } else if (c === '"') {
      inQuotes = true
    } else if (c === ',') {
      record.push(field); field = ''
    } else if (c === '\n') {
      record.push(field); records.push(record)
      field = ''; record = []
    } else if (c !== '\r') {
      field += c
    }
  }
  if (field !== '' || record.length > 0) { record.push(field); records.push(record) }
  return records
}

let questionBank = 0
let questionBankDist = null // 类目/考点/高频分布（enabled=true 口径），CSV 统计成功时重建
try {
  const csvText = readFileSync(bankCsvPath, 'utf8')
  const rows = splitCsvRecords(csvText.replace(/^\uFEFF/, ''))
  const header = rows[0] || []
  const enabledIdx = header.indexOf('enabled')
  if (enabledIdx < 0) throw new Error('表头未找到 enabled 列')
  const body = rows.slice(1).filter((r) => r[enabledIdx] === 'true')
  questionBank = body.length

  // 分布面板（2026-12-22 竞品分析后新增）：subject 类目、考点去重数、高频数。
  // 全部从 enabled=true 行实算，与 questionBank 同一口径，杜绝手填漂移。
  const subjectIdx = header.indexOf('subject')
  const kpIdx = header.indexOf('knowledge_point')
  const freqIdx = header.indexOf('is_frequent')
  if (subjectIdx < 0 || kpIdx < 0) throw new Error('表头未找到 subject / knowledge_point 列')
  const bySubjectMap = new Map()
  for (const r of body) {
    const name = (r[subjectIdx] || '未分类').trim() || '未分类'
    bySubjectMap.set(name, (bySubjectMap.get(name) || 0) + 1)
  }
  questionBankDist = {
    total: questionBank,
    categories: bySubjectMap.size,
    knowledgePoints: new Set(body.map((r) => (r[kpIdx] || '').trim()).filter(Boolean)).size,
    // is_frequent 列实际取值是 '1'/'0'（非 true/false）；2026-12-15 口径高频=382
    frequent: freqIdx >= 0 ? body.filter((r) => r[freqIdx] === '1' || r[freqIdx] === 'true').length : 0,
    bySubject: [...bySubjectMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count })),
    syncedAt: new Date().toISOString().slice(0, 10),
  }
} catch (err) {
  console.error('⚠️ 题库 CSV 统计失败（questionBank 保留原值）：', err.message)
}

const stats = { experiments, examRefs, cheatsheets }

// 基本校验：任一为 0 说明路径不对或源码结构变了，拒绝写入
if (Object.values(stats).some((n) => !Number.isInteger(n) || n <= 0)) {
  console.error('统计异常，拒绝写入：', stats, '\n实验室路径：', labRoot)
  process.exit(1)
}

// 合并写入：保留 labStats.json 里非本脚本生产的字段（如 questionBank），
// CSV 统计成功时用新值覆盖 questionBank，失败时保留原值。
const outFile = path.join(__dirname, '..', 'src', 'data', 'labStats.json')
const merged = JSON.parse(readFileSync(outFile, 'utf8'))
merged.experiments = experiments
merged.examRefs = examRefs
merged.cheatsheets = cheatsheets
if (Number.isInteger(questionBank) && questionBank > 0) merged.questionBank = questionBank
// 分布面板：CSV 成功则整体重建；失败保留旧值（不半写）
if (questionBankDist) merged.questionBankDist = questionBankDist

writeFileSync(outFile, JSON.stringify(merged, null, 2) + '\n', 'utf8')

// 题库分布同步写进实验室仓库（同一真源、两处消费）：实验室 ExamIndexPage 的
// 「题库概况」面板从这里读。CSV 统计失败时不写，保留实验室旧值。
if (questionBankDist) {
  const labStatsOut = path.join(labRoot, 'src', 'content', 'bankStats.json')
  writeFileSync(labStatsOut, JSON.stringify(questionBankDist, null, 2) + '\n', 'utf8')
  console.log('已同步实验室：', labStatsOut)
}

console.log('实验室仓库：', labRoot)
console.log('题库 CSV：', bankCsvPath, '（questionBank =', merged.questionBank, '）')
console.log('统计结果：', JSON.stringify(merged))
console.log('已写入：', outFile)
