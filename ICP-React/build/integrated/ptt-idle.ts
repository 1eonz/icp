/**
 * 仅在多窗口组合的构建内存中补齐 1012 放权编号。旧快照在共享线程丢掉顶层 cid 后，
 * 页端只有 36 号停麦消息，无法再从组号还原本次通话。原 SDK 与 UMP 仍使用各自锁定件。
 */
import ts from 'typescript';

export const eventSource = 'JS_SDK/ICPSDK_Dispatch_Event.js';

/**
 * 精确核对组呼处理器、1012 分支和停麦消息，其他半双工分支也会发送 36，不能一起替换。
 * 返回保留原始语句与发送时机的脚本。上游已更新、缺失或重复该路径时拒绝继续套用旧版适配。
 */
export function withPttIdleCid(source: string) {
  const file = ts.createSourceFile(eventSource, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const targets: ts.Expression[] = [];

  /** 只在原组呼函数体内找到直接发送给页面的 stopCaptureByCid 参数，避免误改上级事件内容。 */
  function visit(node: ts.Node) {
    if (ts.isIfStatement(node) && node.expression.getText(file) === 'event["rsp"] == "1012"') {
      const first = ts.isBlock(node.thenStatement) && node.thenStatement.statements[0];
      const call = first && ts.isExpressionStatement(first) && first.expression;
      if (
        !call ||
        !ts.isCallExpression(call) ||
        call.expression.getText(file) !== 'sendMsg2Page' ||
        call.arguments.length !== 3 ||
        call.arguments[0]!.getText(file) !== 'reqId' ||
        call.arguments[1]!.getText(file) !== 'MessageType.WORKER_REQUEST'
      )
        throw new Error('1012 页端停麦路由已变化，请复核上游逻辑');
      const message = call.arguments[2]!;
      if (!ts.isObjectLiteralExpression(message)) throw new Error('1012 页端停麦消息结构已变化');
      const [id, value] = message.properties;
      if (
        message.properties.length !== 2 ||
        !id ||
        !ts.isPropertyAssignment(id) ||
        id.name.getText(file) !== 'funcId' ||
        id.initializer.getText(file) !== 'FUNCID_ENUM.STOPCAPTUREBYCID' ||
        !value ||
        !ts.isPropertyAssignment(value) ||
        value.name.getText(file) !== 'value' ||
        value.initializer.getText(file) !== 'event["value"]["cid"]'
      )
        throw new Error('1012 停麦编号来源已变化，请复核是否仍需适配');
      targets.push(value.initializer);
    }
    ts.forEachChild(node, visit);
  }
  for (const statement of file.statements) {
    if (!ts.isExpressionStatement(statement)) continue;
    const assignment = statement.expression;
    if (
      ts.isBinaryExpression(assignment) &&
      assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      assignment.left.getText(file) === 'ICPSDK_Dispatch_Event.prototype.delGroupCallNotify' &&
      ts.isFunctionExpression(assignment.right)
    )
      visit(assignment.right.body);
  }
  if (targets.length !== 1) throw new Error('1012 停麦分支数量异常，请核对组呼处理器');
  const target = targets[0]!;
  // 仅免插件多窗口消费本次修复。保留数字 0 和带前导零的字符串，不把组号当作通话号。
  const cid = `cloudICP.config.mode === 'explore_more'
        ? (event.value?.cid ?? event.cid ?? (event.grpid == null ? undefined : cloudICP.grpCidList?.[event.grpid]))
        : event["value"]["cid"]`;
  return source.slice(0, target.getStart(file)) + cid + source.slice(target.end);
}
