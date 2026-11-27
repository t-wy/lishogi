import { analysis } from '../boot';
import type { AnalyseOpts } from '../interfaces';
import { buildStaticOpts, makeStaticUrlsRelative } from '../static';
import { start } from './main';

makeStaticUrlsRelative();

const opts = buildStaticOpts();

window.lishogi.modulesData.analyse = opts;
window.lishogi.registerModule('analyse', (moduleOpts: AnalyseOpts) => analysis(moduleOpts, start));
