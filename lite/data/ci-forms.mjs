import {coreCiForms} from './ci-core.mjs';
import expandedForms from './ci-forms-expanded.json' with {type:'json'};

export const ciForms=[...coreCiForms,...expandedForms];
export const findForm=(id,version)=>ciForms.find(form=>form.id===id&&form.version===version);
