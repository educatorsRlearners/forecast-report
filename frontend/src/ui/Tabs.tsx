import type { ReactNode } from "react";
import { Tab, TabList, TabPanel, Tabs as AriaTabs } from "react-aria-components";

export interface TabItem {
  id: string;
  title: string;
  disabled?: boolean;
  content: ReactNode;
}

export interface TabsProps {
  /** Accessible name of the tab list. Required. */
  label: string;
  tabs: TabItem[];
  /** Uncontrolled start tab. Ignored when `selectedKey` is given. */
  defaultSelectedKey?: string;
  /** Controlled selected tab, for a screen that syncs the tab to the URL. Pair with `onSelectionChange`. */
  selectedKey?: string;
  /** Called with the id of the tab the user picked. */
  onSelectionChange?: (id: string) => void;
}

export function Tabs({ label, tabs, defaultSelectedKey, selectedKey, onSelectionChange }: TabsProps) {
  return (
    <AriaTabs className="tabs" defaultSelectedKey={defaultSelectedKey}
      selectedKey={selectedKey}
      onSelectionChange={onSelectionChange && ((key) => onSelectionChange(String(key)))}
    >
      <TabList className="tab-list" aria-label={label}>
        {tabs.map((t) => (
          <Tab key={t.id} id={t.id} isDisabled={t.disabled} className="tab">
            {t.title}
          </Tab>
        ))}
      </TabList>
      {tabs.map((t) => (
        <TabPanel key={t.id} id={t.id} className="tab-panel">
          {t.content}
        </TabPanel>
      ))}
    </AriaTabs>
  );
}
