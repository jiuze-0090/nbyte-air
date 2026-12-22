/**
 * 把 src/data/labStats.json 的四个规模数字注入静态兜底层 index.html。
 *
 * 背景：index.html 的 SEO 静态正文本身是字面 HTML，不经过 React，
 * 无法直接 import JSON。早先手写死 10/236/12，与 React 层的 234、Contact 的 97
 * 三处漂移且都不是真实值（真实为 10 / 124 / 13）；题库数 1926 也曾在
 * index.html 与 data.ts 两处硬编码漂移。
 *
 * 现在四处共用 labStats.json 单一真源：
 *   · React（data.ts labScaleText、ecosystemLinks、Contact.tsx）→ 直接 import JSON
 *   · 静态层 index.html → 本插件在 transformIndexHtml 阶段替换占位符
 *
 * 占位符形如 <!--LAB_STATS--> / <!--QUESTION_BANK-->，构建后 dist/index.html
 * 里已是纯数字。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import type { Plugin } from 'vite'

interface LabStats {
  experiments: number
  examRefs: number
  cheatsheets: number
  questionBank: number
  questionBankDist?: {
    total: number
    categories: number
    knowledgePoints: number
    frequent: number
  }
}

export function labStatsHtml(): Plugin {
  return {
    name: 'lab-stats-html',
    transformIndexHtml: {
      order: 'pre',
      handler(html: string) {
        const file = fileURLToPath(new URL('../../src/data/labStats.json', import.meta.url))
        const stats: LabStats = JSON.parse(readFileSync(file, 'utf8'))
        const dist = stats.questionBankDist
        return html
          .replace('<!--LAB_STATS-->', String(stats.experiments))
          .replace('<!--LAB_EXAMREFS-->', String(stats.examRefs))
          .replace('<!--LAB_CHEATSHEETS-->', String(stats.cheatsheets))
          .replace('<!--QUESTION_BANK-->', String(stats.questionBank))
          .replace('<!--BANK_CATEGORIES-->', String(dist?.categories ?? '13'))
          .replace('<!--BANK_KPS-->', String(dist?.knowledgePoints ?? '115'))
      },
    },
  }
}
