import test from 'node:test';
import assert from 'node:assert/strict';
import {assertAppend} from '../scripts/company-access/buildings/scale_release.mjs';
test('prior offices cannot be dropped, moved, renamed or replaced at the same total',()=>{
 const old=[{id:'old',address:'A'}];
 assert.doesNotThrow(()=>assertAppend(old,[...old,{id:'new'}],1));
 for(const next of [[{id:'other'},{id:'new'}],[{id:'old',address:'B'},{id:'new'}],[...old,...old]])assert.throws(()=>assertAppend(old,next,1));
});
