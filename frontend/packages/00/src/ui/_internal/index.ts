/**
 * Internals of the ui layer. NOT public API: no package export points here, applications cannot import it.
 * Components of `src/ui/<slug>/` import from this barrel (or from the files directly).
 */
export {usePortalContainer, type PortalContainer} from "../../portal-context";
export {mergeClassName, type ClassNameProp} from "./class-name";
export {uiLayers, a00Layers} from "./layers";
