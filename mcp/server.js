#!/usr/bin/env node
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import {splitLocalSTL} from './local-split.js';

const root=process.env.COLORCUT_ROOT||process.cwd();
const server=new McpServer({name:'colorcut-local',version:'1.4.0'});
let busy=false;
server.registerTool('split_stl',{
  title:'Split a local STL into printable parts',
  description:'Split a closed STL in the configured local root into a new ZIP. No model upload. Always obtain user approval for the input and output paths. Integrated joints require a single split axis and one part per cell; dovetails require a solid cuboid split in two. Candidate orientation is only a heuristic. Test print; strength and assembly are not guaranteed. Output files are never overwritten.',
  inputSchema:{
    input:z.string().min(1).describe('Relative path to an STL under COLORCUT_ROOT'),
    output:z.string().min(1).describe('New relative .zip path under COLORCUT_ROOT; parent must already exist'),
    target:z.number().positive().max(5000).describe('Target longest edge in millimetres'),
    maxEdge:z.number().min(30).max(5000).describe('Printer maximum edge in millimetres'),
    clearance:z.number().min(0).max(1).default(0.4).describe('Diameter clearance in millimetres'),
    jointType:z.enum(['pins','integrated','dovetail']).default('pins').describe('Joint type; integrated and dovetail are experimental and geometrically restricted'),
    autoOrient:z.boolean().default(false).describe('Orient parts to the candidate base when available; verify placement in the slicer'),
    allowLarge:z.boolean().default(false).describe('Explicitly accept memory risk for STL over 50 MiB')
  },
  annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false}
},async args=>{
  if(busy)return {isError:true,content:[{type:'text',text:'Another split is already running.'}]};
  busy=true;
  try{const result=await splitLocalSTL(root,args);return {content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result};}
  catch(error){return {isError:true,content:[{type:'text',text:error instanceof Error?error.message:'Local split failed.'}]};}
  finally{busy=false;}
});
await server.connect(new StdioServerTransport());
