<!--
  The four suits as SVG symbols, defined once per page and reused with <use href="#arc-su-N">. Shapes, never font
  glyphs: iOS turns the suit characters into colour emoji. The fill is currentColor, so a face colours them by `color`.
-->
<script lang="ts">
  // no props: the symbols are static
</script>

<svg class="sprite" aria-hidden="true" focusable="false" width="0" height="0">
  <defs>
    <symbol id="arc-su-0" viewBox="0 0 24 24">
      <path
        fill="currentColor"
        d="M12 1.8C9.5 5.6 3 9.6 3 14.6c0 2.9 2.2 4.8 4.7 4.8 1.5 0 2.7-.6 3.5-1.6-.2 2.4-1 3.9-2.7 5H15.5c-1.7-1.1-2.5-2.6-2.7-5 .8 1 2 1.6 3.5 1.6 2.5 0 4.7-1.9 4.7-4.8C21 9.6 14.5 5.6 12 1.8z"
      />
    </symbol>
    <symbol id="arc-su-1" viewBox="0 0 24 24">
      <path
        fill="currentColor"
        d="M12 21.8C6 16.6 2.2 13 2.2 8.7 2.2 5.6 4.5 3.4 7.3 3.4c1.9 0 3.5 1 4.7 2.9 1.2-1.9 2.8-2.9 4.7-2.9 2.8 0 5.1 2.2 5.1 5.3 0 4.3-3.8 7.9-9.8 13.1z"
      />
    </symbol>
    <symbol id="arc-su-2" viewBox="0 0 24 24">
      <g fill="currentColor">
        <circle cx="12" cy="7.6" r="5.3" />
        <circle cx="6.6" cy="14.6" r="5.3" />
        <circle cx="17.4" cy="14.6" r="5.3" />
        <path d="M10.6 13.5h2.8c.1 3.7.8 6.4 2.4 9.3H8.2c1.6-2.9 2.3-5.6 2.4-9.3z" />
      </g>
    </symbol>
    <symbol id="arc-su-3" viewBox="0 0 24 24">
      <path fill="currentColor" d="M12 1.5l8.4 10.5L12 22.5 3.6 12z" />
    </symbol>
    <symbol id="arc-recycle" viewBox="0 0 24 24">
      <g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M19 12a7 7 0 1 1-2.2-5.1" />
        <path d="M19.5 3.5v4.6h-4.6" />
      </g>
    </symbol>
  </defs>
</svg>

<style>
  .sprite {
    position: absolute;
    width: 0;
    height: 0;
    overflow: hidden;
    pointer-events: none;
  }
</style>
