#!/usr/bin/env node
import {readFileSync} from 'node:fs';
import {TextDecoder} from 'node:util';
import {Document, OrbitValidationError, validate} from './index.js';

const [command, path] = process.argv.slice(2);
if (!['validate','inspect'].includes(command) || !path) {
  console.error('Usage: orbit-ts validate|inspect FILE');
  process.exitCode = 2;
} else {
  try {
    const input = new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(path === '-' ? 0 : path));
    if (command === 'validate') {
      const {errors} = validate(input);
      console.log(JSON.stringify({ok:!errors.length,errors},null,2));
      process.exitCode = Number(Boolean(errors.length));
    } else console.log(JSON.stringify({ok:true,errors:[],inspection:new Document(input).inspect()},null,2));
  } catch (error) {
    const errors = error instanceof OrbitValidationError ? error.diagnostics
      : [{code:'input.unreadable',pointer:'',message:String(error)}];
    console.log(JSON.stringify({ok:false,errors},null,2));
    process.exitCode = 1;
  }
}
