// 构建入口。跳过依赖 import.meta.url 的 Node 入口，随 Worker 一起交付 WASM。
import "sh-syntax/vendors/wasm_exec";
import wasm from "sh-syntax/main.wasm";
import { getProcessor } from "./node_modules/sh-syntax/lib/processor.js";
export { walk } from "./node_modules/sh-syntax/lib/ast.js";
export { createSourceIndex } from "./node_modules/sh-syntax/lib/source.js";
export { RedirOperator, BinCmdOperator } from "./node_modules/sh-syntax/lib/operators.js";
export const parse = getProcessor(wasm);
