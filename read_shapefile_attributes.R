# Read attribute tables from every shapefile in a folder.
#
# Packages: install.packages("sf")

library(sf)

# Use the project's shapefile folder by default.  Replace this with another
# folder path if needed, e.g. shapefile_dir <- choose.dir().
shapefile_dir <- "gadm41_VNM_shp"

shapefiles <- list.files(
  path = shapefile_dir,
  pattern = "\\.shp$",
  full.names = TRUE,
  ignore.case = TRUE
)

if (length(shapefiles) == 0L) {
  stop("No .shp files found in: ", normalizePath(shapefile_dir))
}

# Each element is a regular data frame containing the shapefile's attribute
# table; the geometry column is deliberately removed.
attribute_tables <- setNames(
  lapply(shapefiles, function(shapefile) {
    as.data.frame(st_drop_geometry(st_read(shapefile, quiet = TRUE)))
  }),
  tools::file_path_sans_ext(basename(shapefiles))
)

# Also create one data-frame object per shapefile in the current workspace.
# For example: gadm41_VNM_0_attributes
for (table_name in names(attribute_tables)) {
  assign(paste0(table_name, "_attributes"), attribute_tables[[table_name]], envir = .GlobalEnv)
}

# Inspect a table, for example:
# View(gadm41_VNM_1_attributes)
