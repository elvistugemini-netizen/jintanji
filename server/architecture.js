import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

// 架構說明頁：直接讀取 docs/architecture.md，套上 server/architecture.html 版型後回傳。
// 文件更新後重新整理即可看到最新內容，不需重新建置。
const docPath = resolve('docs', 'architecture.md')
const templatePath = resolve('server', 'architecture.html')
const placeholder = '<!--ARCHITECTURE_MD-->'

async function renderPage() {
  const [markdown, template] = await Promise.all([
    readFile(docPath, 'utf8'),
    readFile(templatePath, 'utf8'),
  ])
  // 避免文件內容提前結束 <script type="text/markdown"> 區塊。
  const safeMarkdown = markdown.replace(/<\/script/gi, '<\\/script')
  return template.replace(placeholder, safeMarkdown)
}

export async function architecturePage(_req, res, next) {
  try {
    const html = await renderPage()
    res.status(200)
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
      })
      .end(html)
  } catch (error) {
    next(error)
  }
}

export const architecturePaths = ['/architecture', '/architecture/']
