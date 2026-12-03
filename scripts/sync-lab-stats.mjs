/**
 * 从实验室仓库源码统计「实验室规模」三个数字，回写 src/data/labStats.json。
 *
 * 背景：官网 index.html / data.ts / Contact.tsx 曾各自写死 236 / 234 / 97，
 * 且都不等于真实值。此脚本让三个数字从实验室 content 单一来源算出，杜绝漂移。
 *
 * 用法（在本机、两仓库都在时执行）：
 *   node scripts/sync-lab-stats.mjs
 * 可选覆盖实验室仓库路径：
 *   node scripts/sync-lab-stats.mjs "D:/wbspace/网站--新字节航空/low-altitude-lab"
 *
 * 统计口径（与站点展示口径一致）：
 *   experiments  = src/experiments/index.ts 里 REGISTRY 的条目数（交互实验）
 *   examRefs     = src/content 下 code: '<数字>' 的唯一题号数（考点题号，去重）
 *   cheatsheets  = src/content/guides.ts 里 GuideTable/GuideItem 导出数（规章速查卡）
 *
 * 注意：Cloudflare Pages 构建环境读不到实验室仓库，故本脚本是「维护时手动运行」，
 * 结果固化进 labStats.json 提交。官网构建只依赖该 JSON，不跨仓库。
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

const stats = { experiments, examRefs, cheatsheets }

// 基本校验：任一为 0 说明路径不对或源码结构变了，拒绝写入
if (Object.values(stats).some((n) => !Number.isInteger(n) || n <= 0)) {
  console.error('统计异常，拒绝写入：', stats, '\n实验室路径：', labRoot)
  process.exit(1)
}

const outFile = path.join(__dirname, '..', 'src', 'data', 'labStats.json')
writeFileSync(outFile, JSON.stringify(stats, null, 2) + '\n', 'utf8')

console.log('实验室仓库：', labRoot)
console.log('统计结果：', JSON.stringify(stats))
console.log('已写入：', outFile)
