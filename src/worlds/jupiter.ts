import { CylinderGeometry, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from "three";
import { SPOT, STRIPES } from "../shared/jupiter";
import { type createStock, KIND } from "./room-set";

/** The Jupiter Ade made: striped by hand, a red spot on it, and a loop of string to hang it by. Its middle is at 0, 0, 0. */
export const addJupiter = (stock: ReturnType<typeof createStock>, r: number, string = 0): void => {
  let from = 0;
  for (const [to, tone] of STRIPES) {
    stock.add(new SphereGeometry(r, 40, 6, 0, Math.PI * 2, from * Math.PI, (to - from) * Math.PI), null, tone, KIND.lume);
    from = to;
  }
  const out = new Vector3(0.30, -0.32, 0.9).normalize();
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), out);
  stock.add(new SphereGeometry(1, 20, 12), new Matrix4().compose(out.multiplyScalar(r * 0.93), turn, new Vector3(0.34, 0.2, 0.1).multiplyScalar(r)), SPOT, KIND.lume);
  stock.add(new TorusGeometry(0.13, 0.03, 6, 18), new Matrix4().makeTranslation(0, r + 0.1, 0), 0xd8c8a0, KIND.cloth);
  if (string > 0) stock.add(new CylinderGeometry(0.022, 0.022, string, 4), new Matrix4().makeTranslation(0, r + 0.2 + string / 2, 0), 0xb9b0a0, KIND.cloth);
};
