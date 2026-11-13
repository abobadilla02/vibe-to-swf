#!/usr/bin/env node
/** stdio entry. stdout carries protocol frames only; everything else goes to stderr (REQ-MCP-023). */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';

const server = createServer();
await server.connect(new StdioServerTransport());
console.error('vibe-to-swf MCP server ready (stdio)');
