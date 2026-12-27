import fs from 'fs';
import vm from 'vm';

export function loadSiteData() {
  const toolsSrc = fs
    .readFileSync('src/data/tools.ts', 'utf8')
    .replace(/export\s+interface\s+ToolDefinition\s*\{[\s\S]*?\}\s*/m, '')
    .replace(/:\s*ToolDefinition\[\]\s*=/g, ' =')
    .replace(/export\s+const\s+/g, 'var ');

  const toolsCtx = {};
  vm.runInNewContext(toolsSrc, toolsCtx, { filename: 'tools.ts' });

  return {
    tools: Array.isArray(toolsCtx.tools) ? toolsCtx.tools : [],
  };
}
