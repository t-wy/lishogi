import { buildStaticOpts, makeStaticUrlsRelative } from '../static';
import './main';

makeStaticUrlsRelative();

window.lishogi.modulesData.editorStatic = buildStaticOpts();
