/**
 * 将测试入口的固定标签与用户给出的标题条件做交集。Playwright 对重复 --grep 只采用最后一个，
 * 直接拼接会让原件专用探针跑在已装配候选上，错误覆盖测量结果。路径、项目等其它参数原样透传。
 */
export function suiteFilter(tag: string | undefined, input: string[]) {
  const args: string[] = [];
  // 媒体入口固定包含自己的标签。工作台入口固定排除所有媒体测试，避免误启压力套件。
  const key = tag ? '--grep' : '--grep-invert';
  const fixed = tag ?? '@media';
  let title: string | undefined;
  for (let i = 0; i < input.length; i++) {
    const arg = input[i]!;
    if (arg === key || (tag && arg === '-g')) title = input[++i];
    else if (arg.startsWith(key + '=')) title = arg.slice(key.length + 1);
    else {
      args.push(arg);
      continue;
    }
    if (!title) throw new Error(key + ' 缺少测试标题条件');
  }
  if (!title) return [key, fixed, ...args];
  // 与 Playwright 的 /表达式/flags 写法兼容，保留用户指定的标志及分组编号。
  const literal = /^\/(.*)\/([ig]*)$/.exec(title);
  const pattern = literal?.[1] ?? title;
  const combined = tag ? '^(?=.*(?:' + fixed + '))(?=.*(?:' + pattern + '))' : '(?:' + fixed + ')|(?:' + pattern + ')';
  return [key, literal ? '/' + combined + '/' + literal[2] : combined, ...args];
}
