import type { Metadata } from "next";
import House from "./House";

export const metadata: Metadata = {
  title: "Which door is yours? · OnTheHouse",
};

export default function Enter() {
  return <House />;
}
