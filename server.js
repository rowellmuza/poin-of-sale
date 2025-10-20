const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(express.static('.')); // Serve static files from current directory
// Fallback route to open UI easily
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'one.html'));
});

// Initialize SQLite database
let db = new sqlite3.Database('./pos.db', (err) => {
  if (err) {
    console.error('Error opening database:', err.message);
  } else {
    console.log('Connected to SQLite database');
    runIntegrityCheck().then((ok) => {
      if (!ok) {
        console.error('SQLite database is corrupted. Attempting auto-repair (rotating file)...');
        try {
          const corruptName = `pos_corrupt_${new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')}.db`;
          db.close(()=>{
            try { fs.renameSync('./pos.db', `./${corruptName}`); } catch(e) { console.error('Rename failed:', e.message); }
            db = new sqlite3.Database('./pos.db', (e2)=>{
              if (e2) console.error('Recreate DB failed:', e2.message);
              else initializeDatabase();
            });
          });
        } catch (e) {
          console.error('Auto-repair failed:', e.message);
        }
      } else {
        initializeDatabase();
      }
    });
  }
});

// Initialize database tables
function initializeDatabase() {
  // Ensure table creation completes before seeding
  db.serialize(() => {
    // Users table
    db.run(`CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'cashier',
      full_name TEXT NOT NULL,
      email TEXT,
      is_active INTEGER DEFAULT 1,
      failed_attempts INTEGER DEFAULT 0,
      lock_until DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_login DATETIME
    )`);

    // Products table
    db.run(`CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      price REAL NOT NULL,
      stock INTEGER NOT NULL,
      category TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Sales table
    db.run(`CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY,
      total REAL NOT NULL,
      user_id TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users (id)
    )`);

    // Sales items table (for individual items in each sale)
    db.run(`CREATE TABLE IF NOT EXISTS sales_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      price REAL NOT NULL,
      subtotal REAL NOT NULL,
      FOREIGN KEY (sale_id) REFERENCES sales (id)
    )`, (err) => {
      if (err) {
        console.error('Error creating tables:', err.message);
        return;
      }
      // Run lightweight migrations if needed (e.g., add missing columns)
      db.all("PRAGMA table_info(sales)", (pragmaErr, rows) => {
        if (pragmaErr) {
          console.error('PRAGMA check failed:', pragmaErr.message);
          // continue to user migrations
        }
        const hasUserId = Array.isArray(rows) && rows.some(col => col.name === 'user_id');
        if (!hasUserId) {
          db.run("ALTER TABLE sales ADD COLUMN user_id TEXT", (alterErr) => {
            if (alterErr) {
              console.error('Failed to add user_id column to sales:', alterErr.message);
            } else {
              console.log('Migration applied: added user_id column to sales');
            }
          });
        }
        // Ensure user security columns exist
        db.all("PRAGMA table_info(users)", (uErr, uRows) => {
          if (uErr) {
            console.error('PRAGMA users failed:', uErr.message);
            seedInitialData();
            return;
          }
          const hasFailed = uRows.some(c=>c.name==='failed_attempts');
          const hasLock = uRows.some(c=>c.name==='lock_until');
          const runSeed = () => seedInitialData();
          if (!hasFailed) {
            db.run("ALTER TABLE users ADD COLUMN failed_attempts INTEGER DEFAULT 0", (e)=>{
              if (e) console.error('Failed to add failed_attempts:', e.message);
              if (!hasLock) {
                db.run("ALTER TABLE users ADD COLUMN lock_until DATETIME", (e2)=>{
                  if (e2) console.error('Failed to add lock_until:', e2.message);
                  runSeed();
                });
              } else runSeed();
            });
          } else if (!hasLock) {
            db.run("ALTER TABLE users ADD COLUMN lock_until DATETIME", (e2)=>{
              if (e2) console.error('Failed to add lock_until:', e2.message);
              runSeed();
            });
          } else {
            runSeed();
          }
        });
      });
    });
  });
}

// Integrity check using PRAGMA quick_check
function runIntegrityCheck(){
  return new Promise((resolve) => {
    db.get('PRAGMA quick_check', (err, row) => {
      if (err) {
        console.error('PRAGMA quick_check failed:', err.message);
        return resolve(false);
      }
      const ok = row && (row['quick_check'] === 'ok' || row[Object.keys(row)[0]] === 'ok');
      resolve(!!ok);
    });
  });
}

// Seed initial data
function seedInitialData() {
  // Check if users exist
  db.get("SELECT COUNT(*) as count FROM users", (err, row) => {
    if (err) {
      console.error('Error checking users count:', err.message);
      return;
    }
    
    if (row.count === 0) {
      // Seed users
      const seedUsers = [
        { 
          id: generateId(), 
          username: "admin", 
          password: "admin123", 
          role: "admin", 
          full_name: "Corazon Alvarez",
          email: "admin@pos.com"
        },
        { 
          id: generateId(), 
          username: "cashier1", 
          password: "cashier123", 
          role: "cashier", 
          full_name: "Corazon Alvarez",
          email: "cashier1@pos.com"
        },
        { 
          id: generateId(), 
          username: "manager1", 
          password: "manager123", 
          role: "manager", 
          full_name: "Corazon Alvarez",
          email: "manager1@pos.com"
        }
      ];

      const userStmt = db.prepare("INSERT INTO users (id, username, password_hash, role, full_name, email) VALUES (?, ?, ?, ?, ?, ?)");
      
      seedUsers.forEach(user => {
        userStmt.run([user.id, user.username, hashPassword(user.password), user.role, user.full_name, user.email]);
      });
      
      userStmt.finalize();
      console.log('Initial users seeded successfully');
    }
  });

  // Check if products exist
  db.get("SELECT COUNT(*) as count FROM products", (err, row) => {
    if (err) {
      console.error('Error checking products count:', err.message);
      return;
    }
    
    if (row.count === 0) {
      // Seed products
      const seedProducts = [
        { id: generateId(), name: "Coke", price: 25, stock: 24, category: "drinks" },
        { id: generateId(), name: "Sprite", price: 25, stock: 18, category: "drinks" },
        { id: generateId(), name: "Water 500ml", price: 15, stock: 30, category: "drinks" },
        { id: generateId(), name: "Chips", price: 30, stock: 20, category: "snacks" },
        { id: generateId(), name: "Biscuits", price: 20, stock: 26, category: "snacks" },
        { id: generateId(), name: "Soap", price: 50, stock: 15, category: "essentials" },
        { id: generateId(), name: "Shampoo", price: 75, stock: 10, category: "essentials" }
      ];

      const productStmt = db.prepare("INSERT INTO products (id, name, price, stock, category) VALUES (?, ?, ?, ?, ?)");
      
      seedProducts.forEach(product => {
        productStmt.run([product.id, product.name, product.price, product.stock, product.category]);
      });
      
      productStmt.finalize();
      console.log('Initial products seeded successfully');
    }
  });
}

// Utility function to generate unique IDs
function generateId() {
  return Math.random().toString(36).slice(2, 9);
}

// Password hashing
function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

// Authentication middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid or expired token' });
    }
    req.user = user;
    next();
  });
}

// Role-based authorization
function requireRole(role) {
  return (req, res, next) => {
    if (req.user.role !== role && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}

// API Routes

// Authentication routes
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  db.get(
    "SELECT * FROM users WHERE username = ? AND is_active = 1",
    [username],
    (err, user) => {
      if (err) {
        return res.status(500).json({ error: `Database error: ${err.message}` });
      }

      // Check lock status
      if (user && user.lock_until) {
        const lockedUntil = new Date(user.lock_until).getTime();
        if (!isNaN(lockedUntil) && lockedUntil > Date.now()) {
          const minutes = Math.ceil((lockedUntil - Date.now())/60000);
          return res.status(423).json({ error: `Account locked. Try again in ${minutes} minute(s).` });
        }
      }

      if (!user || user.password_hash !== hashPassword(password)) {
        // Increment failed attempts and apply lock escalations every 3 failures
        if (user) {
          const attempts = (user.failed_attempts || 0) + 1;
          let lockUntil = null;
          if (attempts % 3 === 0) {
            const cycle = Math.floor(attempts / 3);
            let lockMs = 0;
            if (cycle === 1) lockMs = 5 * 60 * 1000;        // 5 minutes
            else if (cycle === 2) lockMs = 30 * 60 * 1000;   // 30 minutes
            else lockMs = 24 * 60 * 60 * 1000;               // 24 hours
            lockUntil = new Date(Date.now() + lockMs).toISOString();
          }
          db.run("UPDATE users SET failed_attempts = ?, lock_until = COALESCE(?, lock_until) WHERE id = ?", [attempts, lockUntil, user.id]);
        }
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      // Update last login
      db.run("UPDATE users SET last_login = CURRENT_TIMESTAMP, failed_attempts = 0, lock_until = NULL WHERE id = ?", [user.id]);

      // Generate JWT token
      const token = jwt.sign(
        { 
          id: user.id, 
          username: user.username, 
          role: user.role,
          full_name: user.full_name
        },
        JWT_SECRET,
        { expiresIn: '8h' }
      );

      res.json({
        token,
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
          full_name: user.full_name,
          email: user.email
        }
      });
    }
  );
});

app.post('/api/auth/verify', authenticateToken, (req, res) => {
  res.json({ user: req.user });
});

// User management routes (admin only)
app.get('/api/users', authenticateToken, requireRole('admin'), (req, res) => {
  db.all("SELECT id, username, role, full_name, email, is_active, created_at, last_login FROM users", (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

app.post('/api/users', authenticateToken, requireRole('admin'), (req, res) => {
  const { username, password, role, full_name, email } = req.body;

  if (!username || !password || !role || !full_name) {
    return res.status(400).json({ error: 'Username, password, role, and full name are required' });
  }

  const id = generateId();
  const password_hash = hashPassword(password);

  db.run(
    "INSERT INTO users (id, username, password_hash, role, full_name, email) VALUES (?, ?, ?, ?, ?, ?)",
    [id, username, password_hash, role, full_name, email],
    function(err) {
      if (err) {
        if (err.message.includes('UNIQUE constraint failed')) {
          res.status(400).json({ error: 'Username already exists' });
        } else {
          res.status(500).json({ error: err.message });
        }
        return;
      }
      res.json({ id, username, role, full_name, email, message: 'User created successfully' });
    }
  );
});

// Get all products
app.get('/api/products', (req, res) => {
  const { category, search } = req.query;
  let query = "SELECT * FROM products";
  let params = [];

  if (category && category !== 'all') {
    query += " WHERE category = ?";
    params.push(category);
  }

  if (search) {
    const whereClause = category && category !== 'all' ? " AND" : " WHERE";
    query += `${whereClause} name LIKE ?`;
    params.push(`%${search}%`);
  }

  query += " ORDER BY name";

  db.all(query, params, (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

// Get single product
app.get('/api/products/:id', (req, res) => {
  const { id } = req.params;
  
  db.get("SELECT * FROM products WHERE id = ?", [id], (err, row) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    if (!row) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    res.json(row);
  });
});

// Create or update product
app.post('/api/products', (req, res) => {
  const { name, price, stock, category } = req.body;

  if (!name || price === undefined || stock === undefined || !category) {
    return res.status(400).json({ error: 'All fields are required' });
  }

  // Check if product with same name exists
  db.get("SELECT * FROM products WHERE LOWER(name) = LOWER(?)", [name], (err, existingProduct) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }

    if (existingProduct) {
      // Update existing product
      db.run(
        "UPDATE products SET price = ?, stock = ?, category = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [price, stock, category, existingProduct.id],
        function(err) {
          if (err) {
            res.status(500).json({ error: err.message });
            return;
          }
          res.json({ id: existingProduct.id, name, price, stock, category, message: 'Product updated successfully' });
        }
      );
    } else {
      // Create new product
      const id = generateId();
      db.run(
        "INSERT INTO products (id, name, price, stock, category) VALUES (?, ?, ?, ?, ?)",
        [id, name, price, stock, category],
        function(err) {
          if (err) {
            res.status(500).json({ error: err.message });
            return;
          }
          res.json({ id, name, price, stock, category, message: 'Product created successfully' });
        }
      );
    }
  });
});

// Update product
app.put('/api/products/:id', (req, res) => {
  const { id } = req.params;
  const { name, price, stock, category } = req.body;

  if (!name || price === undefined || stock === undefined || !category) {
    return res.status(400).json({ error: 'All fields are required' });
  }

  db.run(
    "UPDATE products SET name = ?, price = ?, stock = ?, category = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    [name, price, stock, category, id],
    function(err) {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }
      if (this.changes === 0) {
        res.status(404).json({ error: 'Product not found' });
        return;
      }
      res.json({ id, name, price, stock, category, message: 'Product updated successfully' });
    }
  );
});

// Delete product
app.delete('/api/products/:id', (req, res) => {
  const { id } = req.params;

  db.run("DELETE FROM products WHERE id = ?", [id], function(err) {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    if (this.changes === 0) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    res.json({ message: 'Product deleted successfully' });
  });
});

// Get all sales
app.get('/api/sales', (req, res) => {
  const { search } = req.query;
  let query = `
    SELECT s.*, 
           GROUP_CONCAT(si.product_name || ' x' || si.quantity || ' (' || si.subtotal || ')', '; ') as items
    FROM sales s
    LEFT JOIN sales_items si ON s.id = si.sale_id
  `;
  let params = [];

  if (search) {
    query += " WHERE s.created_at LIKE ? OR si.product_name LIKE ?";
    params.push(`%${search}%`, `%${search}%`);
  }

  query += " GROUP BY s.id ORDER BY s.created_at DESC";

  db.all(query, params, (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

// Create new sale
app.post('/api/sales', authenticateToken, (req, res) => {
  const { items, total } = req.body;

  if (!items || !Array.isArray(items) || items.length === 0 || total === undefined) {
    return res.status(400).json({ error: 'Invalid sale data' });
  }

  const saleId = generateId();
  const userId = req.user.id;

  // Start transaction
  db.serialize(() => {
    db.run("BEGIN TRANSACTION");

    // Insert sale
    db.run(
      "INSERT INTO sales (id, total, user_id) VALUES (?, ?, ?)",
      [saleId, total, userId],
      function(err) {
        if (err) {
          db.run("ROLLBACK");
          res.status(500).json({ error: err.message });
          return;
        }

        // Insert sale items
        const stmt = db.prepare("INSERT INTO sales_items (sale_id, product_name, quantity, price, subtotal) VALUES (?, ?, ?, ?, ?)");
        
        items.forEach(item => {
          stmt.run([saleId, item.name, item.qty, item.price, item.qty * item.price]);
        });
        
        stmt.finalize((err) => {
          if (err) {
            db.run("ROLLBACK");
            res.status(500).json({ error: err.message });
            return;
          }

          // Update product stock
          const updateStmt = db.prepare("UPDATE products SET stock = stock - ? WHERE id = ?");
          
          items.forEach(item => {
            updateStmt.run([item.qty, item.id]);
          });
          
          updateStmt.finalize((err) => {
            if (err) {
              db.run("ROLLBACK");
              res.status(500).json({ error: err.message });
              return;
            }

            db.run("COMMIT", (err) => {
              if (err) {
                res.status(500).json({ error: err.message });
                return;
              }
              res.json({ id: saleId, message: 'Sale created successfully' });
            });
          });
        });
      }
    );
  });
});

// Get sales statistics
app.get('/api/sales/stats', (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const thisMonth = new Date().toISOString().slice(0, 7);

  const queries = [
    `SELECT COALESCE(SUM(total), 0) as todayTotal FROM sales WHERE DATE(created_at) = ?`,
    `SELECT COALESCE(SUM(total), 0) as monthTotal FROM sales WHERE strftime('%Y-%m', created_at) = ?`,
    `SELECT COUNT(*) as transactionCount FROM sales`
  ];

  const results = {};

  Promise.all([
    new Promise((resolve, reject) => {
      db.get(queries[0], [today], (err, row) => {
        if (err) reject(err);
        else resolve(row.todayTotal);
      });
    }),
    new Promise((resolve, reject) => {
      db.get(queries[1], [thisMonth], (err, row) => {
        if (err) reject(err);
        else resolve(row.monthTotal);
      });
    }),
    new Promise((resolve, reject) => {
      db.get(queries[2], [], (err, row) => {
        if (err) reject(err);
        else resolve(row.transactionCount);
      });
    })
  ]).then(([todayTotal, monthTotal, transactionCount]) => {
    res.json({
      todayTotal,
      monthTotal,
      transactionCount
    });
  }).catch(err => {
    res.status(500).json({ error: err.message });
  });
});

// Clear all sales data
app.delete('/api/sales', (req, res) => {
  db.serialize(() => {
    db.run("BEGIN TRANSACTION");
    
    db.run("DELETE FROM sales_items", (err) => {
      if (err) {
        db.run("ROLLBACK");
        res.status(500).json({ error: err.message });
        return;
      }
      
      db.run("DELETE FROM sales", (err) => {
        if (err) {
          db.run("ROLLBACK");
          res.status(500).json({ error: err.message });
          return;
        }
        
        db.run("COMMIT", (err) => {
          if (err) {
            res.status(500).json({ error: err.message });
            return;
          }
          res.json({ message: 'All sales data cleared successfully' });
        });
      });
    });
  });
});

// Get categories
app.get('/api/categories', (req, res) => {
  db.all("SELECT DISTINCT category FROM products ORDER BY category", (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows.map(row => row.category));
  });
});

// Data backup and restore
app.get('/api/backup', authenticateToken, requireRole('admin'), (req, res) => {
  const fs = require('fs');
  const path = require('path');
  
  try {
    const backupData = {
      timestamp: new Date().toISOString(),
      version: '1.0',
      data: {}
    };

    // Get all data from database
    const tables = ['users', 'products', 'sales', 'sales_items'];
    let completed = 0;

    tables.forEach(table => {
      db.all(`SELECT * FROM ${table}`, (err, rows) => {
        if (err) {
          res.status(500).json({ error: `Failed to backup ${table}: ${err.message}` });
          return;
        }
        
        backupData.data[table] = rows;
        completed++;
        
        if (completed === tables.length) {
          const filename = `pos_backup_${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
          const filepath = path.join(__dirname, filename);
          
          fs.writeFileSync(filepath, JSON.stringify(backupData, null, 2));
          
          res.download(filepath, filename, (err) => {
            if (err) {
              console.error('Download error:', err);
            }
            // Clean up file after download
            setTimeout(() => {
              try {
                fs.unlinkSync(filepath);
              } catch (e) {
                console.error('Cleanup error:', e);
              }
            }, 1000);
          });
        }
      });
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/restore', authenticateToken, requireRole('admin'), (req, res) => {
  const { data } = req.body;
  
  if (!data || !data.data) {
    return res.status(400).json({ error: 'Invalid backup data' });
  }

  // Start transaction
  db.serialize(() => {
    db.run("BEGIN TRANSACTION");
    
    // Clear existing data
    const tables = ['sales_items', 'sales', 'products', 'users'];
    let cleared = 0;
    
    tables.forEach(table => {
      db.run(`DELETE FROM ${table}`, (err) => {
        if (err) {
          db.run("ROLLBACK");
          res.status(500).json({ error: `Failed to clear ${table}: ${err.message}` });
          return;
        }
        
        cleared++;
        if (cleared === tables.length) {
          // Restore data
          restoreData(data.data, res);
        }
      });
    });
  });
});

function restoreData(backupData, res) {
  const tables = ['users', 'products', 'sales', 'sales_items'];
  let restored = 0;
  
  tables.forEach(table => {
    if (backupData[table] && backupData[table].length > 0) {
      const columns = Object.keys(backupData[table][0]);
      const placeholders = columns.map(() => '?').join(', ');
      const stmt = db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`);
      
      backupData[table].forEach(row => {
        const values = columns.map(col => row[col]);
        stmt.run(values);
      });
      
      stmt.finalize((err) => {
        if (err) {
          db.run("ROLLBACK");
          res.status(500).json({ error: `Failed to restore ${table}: ${err.message}` });
          return;
        }
        
        restored++;
        if (restored === tables.length) {
          db.run("COMMIT", (err) => {
            if (err) {
              res.status(500).json({ error: err.message });
              return;
            }
            res.json({ message: 'Data restored successfully' });
          });
        }
      });
    } else {
      restored++;
      if (restored === tables.length) {
        db.run("COMMIT", (err) => {
          if (err) {
            res.status(500).json({ error: err.message });
            return;
          }
          res.json({ message: 'Data restored successfully' });
        });
      }
    }
  });
}

// Start server
app.listen(PORT, () => {
  console.log(`POS System server running on http://localhost:${PORT}`);
  console.log(`Open your browser and go to: http://localhost:${PORT}`);
  console.log(`Login with: admin / admin123`);
});

