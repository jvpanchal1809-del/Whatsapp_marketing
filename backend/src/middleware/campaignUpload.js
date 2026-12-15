const multer = require("multer");
const path = require("path");
const fs = require("fs");

const uploadDir = path.join(__dirname, "../../public/uploads/campaigns");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `campaign-img-${uniqueSuffix}${ext}`);
  },
});

const fileFilter = (req, file, cb) => {
  const allowed = /jpeg|jpg|png|gif|webp|svg/;
  const ext = path.extname(file.originalname).toLowerCase().replace(".", "");
  if (allowed.test(ext) && allowed.test(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error("Only image files (jpeg, jpg, png, gif, webp, svg) are allowed!"), false);
  }
};

const campaignUpload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter,
});

const bundleUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 50 }, // 25MB max per file, up to 50 files
  fileFilter: (req, file, cb) => {
    const allowedExt = /\.(zip|html|htm|jpeg|jpg|png|gif|webp|svg)$/i;
    if (allowedExt.test(file.originalname || "")) {
      cb(null, true);
    } else {
      cb(new Error("Allowed files: .zip, .html, .htm, or image files (png, jpg, gif, webp, svg)."), false);
    }
  },
});

campaignUpload.bundleUpload = bundleUpload;
campaignUpload.uploadDir = uploadDir;

module.exports = campaignUpload;
