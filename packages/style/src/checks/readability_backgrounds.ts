/**
 * What is behind the player per preset, for checklist item 6 (M03 contract §3.7).
 *
 * @module
 */

/**
 * What is actually behind the player, per preset id (docs/art-style readability tables). A slot
 * with "@l2" is compared after the parallax.l2 transform of §6.3 (tint, lightness, contrast).
 * A custom preset without an entry uses ["felt-grass"] when it defines that slot, else nothing.
 */
export const READABILITY_BACKGROUNDS: Readonly<Record<string, readonly string[]>> = {
  diorama: ["felt-grass", "sand-path"],
  storybook: ["horizon", "felt-grass", "hill-near@l2"],
};

/** Documented weak spots (storybook.md "Known weak spots and their fixes"); reported nowhere. */
export const READABILITY_EXCEPTIONS: readonly {
  readonly palette: string;
  readonly background: string;
  readonly reason: string;
}[] = [
  {
    palette: "storybook/twilight",
    background: "hill-near@l2",
    reason: "storybook.md: rim 0.7 and the back light outline the hero against the dusk hills",
  },
];
