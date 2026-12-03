/**
 * 把 src/data/icp.json 的备案号注入静态兜底层 index.html。
 *
 * 与 React 层（Footer.tsx import icp.json）共用同一份真源：
 *   · number 为空  → 占位符替换为空串，静态层不显示备案行（当前状态）
 *   · number 非空  → 注入带工信部链接的备案行，与 React 渲染一致
 *
 * 备案号下来后只需填 src/data/icp.json 的 number，两处自动同步，不改此插件。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import type { Plugin } from 'vite'

interface IcpData {
  number: string
  policeNumber: string
}

/** 防注入：备案号来自本地 JSON，仍转义 HTML 特殊字符，避免破坏静态层结构 */
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!
  ))
}

export function icpHtml(): Plugin {
  return {
    name: 'icp-html',
    transformIndexHtml: {
      order: 'pre',
      handler(html: string) {
        const file = fileURLToPath(new URL('../../src/data/icp.json', import.meta.url))
        const icp: IcpData = JSON.parse(readFileSync(file, 'utf8'))
        const number = (icp.number || '').trim()

        const line = number
          ? `<p>网站备案号：<a href="https://beian.miit.gov.cn" target="_blank" rel="noopener noreferrer">${esc(number)}</a>，可在工信部备案系统查询。</p>`
          : ''

        return html.replace('<!--ICP_LINE-->', line)
      },
    },
  }
}
