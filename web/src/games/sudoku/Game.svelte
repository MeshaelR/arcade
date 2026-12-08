<script lang="ts">
  import type { StubPuzzle, StubState } from '../../../../games/core/stub';
  import type { GameProps } from '../../../../games/core/types';
  import StubGame from '../StubGame.svelte';
  // STUB. Replace this whole file with the real play surface (README, "How to add a game").
  // Type the props with your own puzzle/state: GameProps<MyPuzzle, MyState>.
  let props: GameProps<StubPuzzle, StubState> = $props();
</script>

<StubGame {...props} />
