import type { Context } from "./context";
import { activityView, kitView } from "./pages";

export const activityList = ({ app, url, user }: Context) => activityView(app, user!, url.searchParams);
export const kit = ({ user }: Context) => kitView(user!);
