import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** On a narrow screen one part of a tool is there at a time. These are the ways between them, within reach of a thumb. */
export function Views<T extends string>({ list, shown, onShow, children }: { list: readonly { id: T; name: string; Icon: LucideIcon }[]; shown: T; onShow: (id: T) => void; children?: ReactNode }) {
  return (
    <div className="views" role="group" aria-label="View">
      {list.map(({ id, name, Icon }) => (
        <button key={id} type="button" aria-pressed={shown === id} onClick={() => onShow(id)}>
          <Icon size={20} aria-hidden="true" />
          <span>{name}</span>
        </button>
      ))}
      {children}
    </div>
  );
}
