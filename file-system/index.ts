import * as kernel from '@/kernel';
import * as bin from '@/bin';

const bind = (obj: object) => {
  for (const [name, value] of Object.entries(obj)) {
    //  if (typeof value !== 'function') continue;
    (globalThis as Record<string, unknown>)[name] = value;
  }
};

bind(kernel);
bind(bin);
