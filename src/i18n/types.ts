export type Params = Record<string, string | number>
/** 文本里的 {name} 换成参数；需要单复数变化的语言写成函数 */
export type Msg = string | ((p: Params) => string)
