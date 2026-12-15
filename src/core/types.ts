// 中间块模型与帖子模型。见 spec“输入格式与解析”“帖子单位与切分规则”。

/** 行内格式区间，偏移基于块的纯文本 */
export interface Mark {
  type: 'italic' | 'bold' | 'link' | 'ruby' | 'code' | 'noteref'
  start: number
  end: number
  /** link 的地址 */
  href?: string
  /** ruby 的注音文字 */
  ruby?: string
  /** noteref 指向的脚注 ID */
  target?: string
}

interface BlockBase {
  /** 块 ID：`章节序号:块序号` */
  id: string
  /**
   * 纯文本。多部分的块用换行连接：
   * - list：每项一行
   * - blockquote / footnote：每段一行
   * - poem：每行一行，诗节之间空一行（\n\n）
   * - image：图注（可为空）
   * - heading：标题组（如章序号 + 章名）每部分一行
   * 除 code 外，文本中不会出现其他换行。
   */
  text: string
  marks: Mark[]
}

export interface ParagraphBlock extends BlockBase { type: 'paragraph' }
export interface HeadingBlock extends BlockBase { type: 'heading'; level: number }
export interface BlockquoteBlock extends BlockBase { type: 'blockquote' }
export interface ListBlock extends BlockBase { type: 'list'; ordered: boolean; startNumber?: number }
export interface PoemBlock extends BlockBase { type: 'poem' }
export interface ImageBlock extends BlockBase { type: 'image'; src: string; alt?: string }
export interface TableBlock extends BlockBase { type: 'table'; rows: string[][] }
export interface CodeBlock extends BlockBase { type: 'code'; lang?: string }
export interface FootnoteBlock extends BlockBase { type: 'footnote'; noteId: string }
export interface SeparatorBlock extends BlockBase { type: 'separator' }

export type Block =
  | ParagraphBlock
  | HeadingBlock
  | BlockquoteBlock
  | ListBlock
  | PoemBlock
  | ImageBlock
  | TableBlock
  | CodeBlock
  | FootnoteBlock
  | SeparatorBlock

export interface Chapter {
  index: number
  /** 章标题块的 ID；没有标题的章（如“前言”）为空 */
  titleBlockId?: string
  /** 书自带目录里的条目文字，用于目录置顶帖；没有目录条目时为空 */
  label?: string
  /** 按原文顺序的块，含章标题块 */
  blocks: Block[]
}

export interface BookMeta {
  title: string
  author?: string
  date?: string
  description?: string
  cover?: string
}

export interface Book {
  /** 原文件 SHA-256 */
  id: string
  meta: BookMeta
  chapters: Chapter[]
  /** 脚注，按 noteId 索引；不进入正文流 */
  footnotes: Record<string, FootnoteBlock>
}

/** 书内的图片等资源，按书内路径索引 */
export interface Resource {
  type: string
  data: Uint8Array
}

export interface ParsedBook {
  book: Book
  resources: Record<string, Resource>
}

// ---------- 切分结果 ----------

/** 帖子正文中的一段原文：某个块的 [start, end) */
export interface TextSegment {
  blockId: string
  start: number
  end: number
}

export type Attachment =
  | { kind: 'quote'; blockId: string; start: number; end: number }
  | { kind: 'table'; blockId: string }
  | { kind: 'code'; blockId: string }
  | { kind: 'images'; blockIds: string[] }

export interface Post {
  chapter: number
  /** main = 章节主帖；reply = 回复；section = 小节分隔帖 */
  kind: 'main' | 'reply' | 'section'
  /** 主帖的章标题块 */
  titleBlockId?: string
  segments: TextSegment[]
  attachment?: Attachment
  /** 本帖文字引用到的脚注 noteId，按出现顺序 */
  footnotes: string[]
  /** 最后一段是硬切的，下一条帖子接着这句话 */
  continues: boolean
  /** 本帖前有场景分隔线 */
  separatorBefore: boolean
  /** 1 起的章内编号 */
  index: number
  total: number
}
