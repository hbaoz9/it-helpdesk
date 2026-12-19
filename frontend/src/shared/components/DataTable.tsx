import { Grid, Table } from 'antd';
import type { TableProps } from 'antd';
import './DataTable.css';

interface DataTableProps<Row extends object> extends TableProps<Row> {
  compact?: boolean;
}

/** Same columns, data and handlers at every width; narrow operational tables stack the cells. */
export default function DataTable<Row extends object>({
  compact = true, className = '', columns, pagination, scroll, ...props
}: DataTableProps<Row>) {
  const { md } = Grid.useBreakpoint();
  const stacked = compact && md === false;
  const displayColumns = stacked ? columns?.map((column) => {
    const { title, onCell } = column;
    return {
      ...column,
      fixed: undefined,
      responsive: undefined,
      onCell: (record: Row, index?: number) => ({
        ...onCell?.(record, index),
        'data-column-label': typeof title === 'string' ? title : undefined,
      }),
    };
  }) : columns;

  return <Table<Row>
    size="small"
    {...props}
    className={`sd-data-table ${stacked ? 'sd-data-table--stacked ' : ''}${className}`}
    columns={displayColumns}
    scroll={stacked ? undefined : scroll}
    pagination={pagination === false ? false : { hideOnSinglePage: true, ...pagination }}
  />;
}
