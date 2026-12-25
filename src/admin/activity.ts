import { activityView } from "../views/activity";
import type { Context } from "./context";

export const activityList = ({ app, url, user }: Context) => activityView(app, user!, url.searchParams);
