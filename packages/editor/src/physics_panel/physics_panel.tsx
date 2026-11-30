/**
 * The physics panel (EDT-17, M08 §15.2): "Show colliders", and for the primary selected Entity's
 * collider the collision layer and the Trigger checkbox. The rest of `collider` and `rigidBody` is
 * edited in the inspector; sizes with the collider gizmo.
 *
 * @module
 */

import type { VNode } from "preact";
import { useState } from "preact/hooks";
import { liveEntity } from "../prefab_editing/create_prefab.ts";
import { contentTools } from "../save/content_tools.ts";
import type { ContentContext, ContentPanel } from "../save/seams.ts";

/** The collider fields this panel edits (structural: the editor does not import physics values). */
interface ColliderFields {
  readonly layer: string;
  readonly sensor: boolean;
}

function PhysicsView(props: { readonly context: ContentContext }): VNode {
  const { context } = props;
  const physics = context.host.physics;
  const [showColliders, setShowColliders] = useState(physics?.debugView ?? false);
  if (physics === null) {
    return (
      <section data-editor-panel="physics" aria-label="Physics">
        <p>This Game has no physics.</p>
      </section>
    );
  }
  const uid = context.session.selection.primary.value;
  const entity = uid === null ? undefined : liveEntity(context.host.world, uid);
  const collider = (entity as { readonly collider?: ColliderFields } | undefined)?.collider;
  const setField = (path: string, value: unknown) => {
    if (uid === null) return;
    context.session.commands.run(contentTools().setFieldCommand(uid, "collider", path, value));
  };
  return (
    <section data-editor-panel="physics" aria-label="Physics">
      <label>
        <input
          type="checkbox"
          data-editor-action="editor.showColliders"
          checked={showColliders}
          onChange={() => {
            physics.debugView = !showColliders;
            setShowColliders(!showColliders);
          }}
        />
        Show colliders
      </label>
      {collider === undefined ? <p>Select an Entity with a collider.</p> : (
        <fieldset>
          <legend>Collider of {uid}</legend>
          <label>
            Layer
            <select
              value={collider.layer}
              onChange={(event) => setField("layer", event.currentTarget.value)}
            >
              {physics.layerNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={collider.sensor}
              onChange={() => setField("sensor", !collider.sensor)}
            />
            Trigger (detects overlaps, does not block)
          </label>
        </fieldset>
      )}
    </section>
  );
}

/** The physics panel (right dock). */
export const PHYSICS_PANEL: ContentPanel = {
  name: "physics",
  title: "Physics",
  dock: "right",
  render: (context) => <PhysicsView context={context} />,
};
