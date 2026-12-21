import fs from 'node:fs';
import path from 'node:path';
import {deserialize,serialize} from 'node:v8';
import type {GameEngine} from './gameEngine.js';

// One local show per hotel launcher. A rename leaves the last complete save intact on interruption.
export class Recovery {
  constructor(private file:string) {}

  load(engine:GameEngine) {
    if (!fs.existsSync(this.file)) return;
    try {
      const save = deserialize(fs.readFileSync(this.file));
      if (Date.now()-save.savedAt > 24*60*60*1000) {
        fs.unlinkSync(this.file);
        return;
      }
      engine.restore(save);
    } catch (error) {
      console.error('Could not restore show', error);
      engine.setSaveFailed(true);
      try { fs.renameSync(this.file,this.file+'.invalid-'+Date.now()); } catch {}
    }
  }

  write(engine:GameEngine) {
    try {
      const save = engine.checkpoint();
      if (!save) {
        fs.rmSync(this.file,{force:true});
        return;
      }
      fs.mkdirSync(path.dirname(this.file),{recursive:true});
      fs.writeFileSync(this.file+'.tmp',serialize(save),{mode:0o600,flush:true});
      fs.renameSync(this.file+'.tmp',this.file);
      engine.setSaveFailed(false);
    } catch (error) {
      console.error('Could not save show',error);
      engine.setSaveFailed(true);
    }
  }
}
