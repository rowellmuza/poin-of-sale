# POS System with SQLite Database

A modern Point of Sale (POS) system built with HTML, CSS, JavaScript frontend and Node.js backend with SQLite database.

## Features

- **Point of Sale**: Add products to cart, manage quantities, and process sales
- **Inventory Management**: Add, edit, delete products with categories and stock tracking
- **Sales Reports**: View daily/monthly sales statistics and transaction history
- **Data Export**: Export inventory and sales data to CSV
- **Real-time Updates**: Stock levels update automatically after sales

## Prerequisites

- Node.js (version 14 or higher)
- npm (comes with Node.js)

## Installation & Setup

1. **Install Dependencies**
   ```bash
   npm install
   ```

2. **Start the Server**
   ```bash
   npm start
   ```
   
   For development with auto-restart:
   ```bash
   npm run dev
   ```

3. **Access the Application**
   - Open your browser and go to: `http://localhost:3000`
   - Login with:
     - Username: `admin`
     - Password: `123`

## Database

The system uses SQLite database (`pos.db`) which will be created automatically when you first run the server. The database includes:

- **products**: Product information (name, price, stock, category)
- **sales**: Sales transactions
- **sales_items**: Individual items in each sale

## API Endpoints

### Products
- `GET /api/products` - Get all products (with optional category and search filters)
- `GET /api/products/:id` - Get single product
- `POST /api/products` - Create or update product
- `PUT /api/products/:id` - Update product
- `DELETE /api/products/:id` - Delete product

### Sales
- `GET /api/sales` - Get all sales (with optional search filter)
- `POST /api/sales` - Create new sale
- `DELETE /api/sales` - Clear all sales data

### Statistics
- `GET /api/sales/stats` - Get sales statistics (today's total, month total, transaction count)

### Categories
- `GET /api/categories` - Get all product categories

## File Structure

```
pos-system/
├── server.js          # Node.js backend server
├── package.json       # Dependencies and scripts
├── one.html          # Main HTML file
├── script.js         # Frontend JavaScript (updated for API calls)
├── body.css          # Styling
├── pos.db            # SQLite database (created automatically)
└── README.md         # This file
```

## Migration from localStorage

The system has been migrated from localStorage to SQLite database:

- **Before**: Data stored in browser's localStorage
- **After**: Data stored in SQLite database with proper relationships
- **Benefits**: 
  - Data persistence across browser sessions
  - Better data integrity
  - Support for concurrent users
  - Proper backup and recovery

## Usage

1. **Login**: Use admin/123 to access the system
2. **Point of Sale**: Browse products, add to cart, and checkout
3. **Inventory**: Add new products or edit existing ones
4. **Reports**: View sales statistics and transaction history
5. **Export**: Download inventory and sales data as CSV files

## Development

To modify the system:

1. **Backend changes**: Edit `server.js`
2. **Frontend changes**: Edit `script.js`, `one.html`, or `body.css`
3. **Database changes**: Modify the database schema in the `initializeDatabase()` function

## Troubleshooting

- **Server won't start**: Check if port 3000 is available
- **Database errors**: Delete `pos.db` file to reset the database
- **API errors**: Check browser console for error messages
- **Login issues**: Ensure you're using admin/123 credentials

## License

MIT License - feel free to modify and use for your projects.


