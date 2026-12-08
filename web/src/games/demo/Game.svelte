<script lang="ts">
  import type { StubPuzzle, StubState } from '../../../../games/core/stub';
  import type { GameProps } from '../../../../games/core/types';
  import StubGame from '../StubGame.svelte';
  // Permanent fixture: the shell's e2e specs drive these controls. Real games never replace this file.
  let props: GameProps<StubPuzzle, StubState> = $props();
</script>

<StubGame {...props} />
