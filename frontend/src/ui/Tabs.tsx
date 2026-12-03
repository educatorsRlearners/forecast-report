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
  defaultSelectedKey?: string;
}

export function Tabs({ label, tabs, defaultSelectedKey }: TabsProps) {
  const firstEnabled = tabs.find((t) => !t.disabled)?.id;
  return (
    <AriaTabs className="tabs" defaultSelectedKey={defaultSelectedKey ?? firstEnabled}>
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
