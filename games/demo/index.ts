import { makeStub } from '../core/stub';
import { meta } from './meta';

// Permanent fixture for the shell's end-to-end tests (saves, results, board, offline). Do not replace it.
export default makeStub(meta, 1);
